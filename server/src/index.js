import { sendPush } from './push.js';
import { parseWhen, fmtAms } from './time.js';

const DAY = 864e5;
const MAX_FILE = 24 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Device, X-Filename',
  'Access-Control-Max-Age': '86400',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const fail = (msg, status = 400) => json({ error: msg }, status);
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      return await route(req, env, ctx, url);
    } catch (e) {
      console.error(e);
      return fail('server error: ' + e.message, 500);
    }
  },
  async scheduled(_evt, env, ctx) {
    ctx.waitUntil(pushDue(env).then(() => nagDue(env)));
  },
};

function authed(req, env) {
  const h = req.headers.get('authorization') || '';
  const got = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const want = env.APP_KEY || '';
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

async function route(req, env, ctx, url) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/pair/claim' && m === 'POST') return pairClaim(req, env);
  if (p === '/api/vapid' && m === 'GET') return json({ key: env.VAPID_PUBLIC });
  if (!authed(req, env)) return fail('unauthorized', 401);

  const dev = req.headers.get('x-device') || null;
  if (dev) {
    const now = Date.now();
    ctx.waitUntil(env.DB.prepare('UPDATE devices SET last_seen=? WHERE id=? AND (last_seen IS NULL OR last_seen < ?)')
      .bind(now, dev, now - 5 * 60e3).run());
  }

  // ---- sync
  if (p === '/api/sync' && m === 'GET') {
    const since = Number(url.searchParams.get('since') || 0);
    const notesQ = since
      ? env.DB.prepare('SELECT * FROM notes WHERE updated_at > ? ORDER BY updated_at').bind(since)
      : env.DB.prepare('SELECT * FROM notes WHERE deleted=0 AND (done_at IS NULL OR done_at > ?) ORDER BY updated_at').bind(Date.now() - 30 * DAY);
    const [notes, devices, settings] = await env.DB.batch([notesQ, devicesQ(env), env.DB.prepare('SELECT k, v FROM settings')]);
    return json({ now: Date.now(), notes: notes.results.map(outNote), devices: devices.results.map(outDevice), settings: outSettings(settings.results) });
  }

  // ---- settings shared by all devices
  if (p === '/api/settings' && m === 'PATCH') {
    const b = await req.json();
    if ('nag' in b) {
      const nag = Math.max(0, Math.min(24 * 60, Math.round(Number(b.nag) || 0)));
      await env.DB.batch([
        env.DB.prepare('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)').bind('nag', String(nag)),
        // re-plan repeat reminders with the new interval
        nag
          ? env.DB.prepare('UPDATE notes SET nag_at = ? WHERE nag_at IS NOT NULL').bind(Date.now() + nag * 60e3)
          : env.DB.prepare('UPDATE notes SET nag_at = NULL'),
      ]);
    }
    return json({ settings: outSettings((await env.DB.prepare('SELECT k, v FROM settings').all()).results) });
  }

  // ---- devices
  if (p === '/api/devices' && m === 'POST') {
    const b = await req.json();
    const kind = b.kind === 'phone' ? 'phone' : 'pc';
    const d = { id: newId(), name: String(b.name || (kind === 'phone' ? 'iPhone' : 'PC')).slice(0, 40), kind, created_at: Date.now() };
    await env.DB.prepare('INSERT INTO devices (id,name,kind,created_at,last_seen) VALUES (?,?,?,?,?)')
      .bind(d.id, d.name, d.kind, d.created_at, d.created_at).run();
    return json({ device: d });
  }
  if (p === '/api/devices' && m === 'GET') {
    const r = await devicesQ(env).all();
    return json({ devices: r.results.map(outDevice) });
  }
  const dm = p.match(/^\/api\/devices\/(\w+)$/);
  if (dm && m === 'PATCH') {
    const b = await req.json();
    if (typeof b.name === 'string') await env.DB.prepare('UPDATE devices SET name=? WHERE id=?').bind(b.name.slice(0, 40), dm[1]).run();
    if ('push' in b) await env.DB.prepare('UPDATE devices SET push=?, push_since=? WHERE id=?')
      .bind(b.push ? JSON.stringify(b.push) : null, b.push ? Date.now() : null, dm[1]).run();
    return json({ ok: true });
  }
  if (dm && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM devices WHERE id=?').bind(dm[1]).run();
    return json({ ok: true });
  }

  // ---- pairing
  if (p === '/api/pair/start' && m === 'POST') {
    const now = Date.now();
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
    const expires = now + 10 * 60e3;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM pair_codes WHERE expires < ?').bind(now),
      env.DB.prepare('INSERT OR REPLACE INTO pair_codes (code, expires, fails) VALUES (?,?,0)').bind(code, expires),
    ]);
    return json({ code, expires });
  }

  // ---- notes
  if (p === '/api/notes' && m === 'POST') {
    const b = await req.json();
    const note = await createNote(env, ctx, { ...b, from: dev });
    return json({ note });
  }
  const nm = p.match(/^\/api\/notes\/(\w+)$/);
  if (nm && m === 'PATCH') return json({ note: await patchNote(env, ctx, nm[1], await req.json(), dev) });
  if (nm && m === 'DELETE') {
    const row = await env.DB.prepare('SELECT attachments FROM notes WHERE id=?').bind(nm[1]).first();
    if (row) {
      for (const a of JSON.parse(row.attachments || '[]')) ctx.waitUntil(env.FILES.delete('f:' + a.key));
      await env.DB.prepare("UPDATE notes SET deleted=1, text='', attachments='[]', link=NULL, push_pending=0, updated_at=? WHERE id=?")
        .bind(Date.now(), nm[1]).run();
    }
    return json({ ok: true });
  }

  // ---- files
  if (p === '/api/files' && m === 'POST') {
    const name = decodeURIComponent(req.headers.get('x-filename') || 'file');
    const type = req.headers.get('content-type') || 'application/octet-stream';
    const buf = await req.arrayBuffer();
    return json(await storeFile(env, buf, name, type));
  }
  const fm = p.match(/^\/api\/files\/(\w+)$/);
  if (fm && m === 'GET') {
    const { value, metadata } = await env.FILES.getWithMetadata('f:' + fm[1], 'arrayBuffer');
    if (!value) return fail('not found', 404);
    const download = url.searchParams.has('download');
    return new Response(value, {
      headers: {
        'content-type': metadata?.type || 'application/octet-stream',
        'cache-control': 'private, max-age=31536000, immutable',
        'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(metadata?.name || 'file')}`,
        ...CORS,
      },
    });
  }

  // ---- iOS Shortcuts: one call, plain fields
  if (p === '/api/quick' && m === 'POST') return quick(req, env, ctx);

  return fail('not found', 404);
}

const devicesQ = (env) =>
  env.DB.prepare('SELECT id,name,kind,created_at,last_seen,(push IS NOT NULL) AS has_push FROM devices ORDER BY created_at');

function outDevice(d) {
  return { id: d.id, name: d.name, kind: d.kind, created_at: d.created_at, last_seen: d.last_seen, has_push: !!d.has_push };
}

function outNote(n) {
  return {
    id: n.id,
    text: n.text,
    targets: JSON.parse(n.targets || '["all"]'),
    remind_at: n.remind_at,
    from_device: n.from_device,
    attachments: JSON.parse(n.attachments || '[]'),
    link: n.link ? JSON.parse(n.link) : null,
    created_at: n.created_at,
    updated_at: n.updated_at,
    done_at: n.done_at,
    deleted: !!n.deleted,
  };
}

function normTargets(t) {
  if (!Array.isArray(t) || !t.length || t.includes('all')) return ['all'];
  return [...new Set(t.map(String))].slice(0, 20);
}

async function storeFile(env, buf, name, type) {
  if (buf.byteLength > MAX_FILE) throw new Error('file too large (max 24 MB)');
  const key = newId() + newId();
  name = String(name).slice(0, 120);
  await env.FILES.put('f:' + key, buf, { metadata: { name, type } });
  return { key, name, type, size: buf.byteLength };
}

async function createNote(env, ctx, b) {
  const now = Date.now();
  // Any reminder time counts, even one that is already (just) past: it fires right away.
  const remind = b.remind_at != null && Number.isFinite(Number(b.remind_at)) && Number(b.remind_at) > 0
    ? Math.max(Math.round(Number(b.remind_at)), now) : null;
  const n = {
    id: newId(),
    text: String(b.text || '').slice(0, 20000),
    targets: normTargets(b.targets),
    remind_at: remind,
    from_device: b.from || null,
    attachments: Array.isArray(b.attachments) ? b.attachments.slice(0, 20) : [],
    created_at: now,
  };
  await env.DB.prepare(`INSERT INTO notes (id,text,targets,remind_at,from_device,attachments,created_at,updated_at,due_at,push_pending)
    VALUES (?,?,?,?,?,?,?,?,?,1)`)
    .bind(n.id, n.text, JSON.stringify(n.targets), n.remind_at, n.from_device, JSON.stringify(n.attachments), now, now, remind || now)
    .run();
  const link = firstUrl(n.text);
  if (link) ctx.waitUntil(fetchLinkMeta(env, n.id, link));
  if (!remind || remind <= now + 5e3) ctx.waitUntil(pushDue(env, n.id));
  return { ...n, link: link ? { url: link } : null, updated_at: now, done_at: null, deleted: false };
}

async function patchNote(env, ctx, id, b, dev) {
  const row = await env.DB.prepare('SELECT * FROM notes WHERE id=?').bind(id).first();
  if (!row || row.deleted) throw new Error('note not found');
  const now = Date.now();
  const sets = ['updated_at=?'];
  const vals = [now];
  if (typeof b.text === 'string') {
    sets.push('text=?'); vals.push(b.text.slice(0, 20000));
    const link = firstUrl(b.text);
    if (link && link !== (row.link && JSON.parse(row.link).url)) ctx.waitUntil(fetchLinkMeta(env, id, link));
    if (!link) sets.push('link=NULL');
  }
  if ('targets' in b) {
    sets.push('targets=?', 'pushed=?', 'push_pending=?');
    vals.push(JSON.stringify(normTargets(b.targets)), '[]', row.done_at ? 0 : 1);
  }
  let pushNow = false;
  if ('remind_at' in b) {
    const r = b.remind_at != null && Number(b.remind_at) > 0 ? Math.max(Math.round(Number(b.remind_at)), now) : null;
    pushNow = !!r && r <= now + 5e3;
    // the device that pressed "Show now" doesn't need a buzz for it
    sets.push('remind_at=?', 'due_at=?', 'pushed=?', 'push_pending=?', 'nag_at=NULL', 'done_at=NULL');
    vals.push(r, r || now, JSON.stringify(pushNow && dev ? [dev] : []), r ? 1 : 0);
  }
  if ('done' in b) {
    sets.push('done_at=?');
    vals.push(b.done ? now : null);
    if (b.done) sets.push('push_pending=0', 'nag_at=NULL');
  }
  await env.DB.prepare(`UPDATE notes SET ${sets.join(', ')} WHERE id=?`).bind(...vals, id).run();
  if (pushNow) ctx.waitUntil(pushDue(env, id));
  return outNote(await env.DB.prepare('SELECT * FROM notes WHERE id=?').bind(id).first());
}

// ---------------------------------------------------------------- phone pushes

async function pushDue(env, onlyId) {
  const now = Date.now();
  const phones = (await env.DB.prepare('SELECT id,name,push,push_since FROM devices WHERE push IS NOT NULL').all()).results;
  const q = onlyId
    ? env.DB.prepare('SELECT * FROM notes WHERE id=? AND push_pending=1 AND due_at <= ?').bind(onlyId, now)
    : env.DB.prepare('SELECT * FROM notes WHERE push_pending=1 AND due_at <= ? LIMIT 50').bind(now);
  const notes = (await q.all()).results;
  if (!notes.length) return;
  const names = Object.fromEntries((await devicesQ(env).all()).results.map((d) => [d.id, d.name]));
  const nag = await nagMinutes(env);

  for (const n of notes) {
    const targets = JSON.parse(n.targets);
    const pushed = new Set(JSON.parse(n.pushed || '[]'));
    // plain notes older than a day are old news; reminders always go out, even if they were missed
    const stale = !n.remind_at && n.due_at < now - DAY;
    if (!stale && !n.deleted && !n.done_at) {
      for (const ph of phones) {
        if (pushed.has(ph.id)) continue;
        if (!targets.includes('all') && !targets.includes(ph.id)) continue;
        if (!n.remind_at && n.from_device === ph.id) continue; // you just sent it from this phone
        if (!n.remind_at && ph.push_since && ph.push_since > n.due_at + 60e3) continue;
        pushed.add(ph.id);
        const title = n.remind_at && now - n.remind_at > 10 * 60e3 ? 'Missed reminder' : null;
        await pushTo(env, ph, notePayload(n, names, title));
      }
    }
    const nagAt = n.remind_at && nag && !n.done_at && !n.deleted ? now + nag * 60e3 : null;
    await env.DB.prepare('UPDATE notes SET push_pending=0, pushed=?, nag_at=? WHERE id=?').bind(JSON.stringify([...pushed]), nagAt, n.id).run();
  }
}

// Reminders you haven't ticked off buzz again every `nag` minutes.
async function nagDue(env) {
  const now = Date.now();
  const notes = (await env.DB.prepare('SELECT * FROM notes WHERE nag_at IS NOT NULL AND nag_at <= ? LIMIT 50').bind(now).all()).results;
  if (!notes.length) return;
  const nag = await nagMinutes(env);
  const phones = (await env.DB.prepare('SELECT id,name,push FROM devices WHERE push IS NOT NULL').all()).results;
  const names = Object.fromEntries((await devicesQ(env).all()).results.map((d) => [d.id, d.name]));
  for (const n of notes) {
    const live = !n.done_at && !n.deleted && n.remind_at && n.remind_at <= now && nag;
    if (live) {
      const targets = JSON.parse(n.targets);
      for (const ph of phones) {
        if (targets.includes('all') || targets.includes(ph.id)) await pushTo(env, ph, notePayload(n, names, 'Still to do'));
      }
    }
    await env.DB.prepare('UPDATE notes SET nag_at=? WHERE id=?').bind(live ? now + nag * 60e3 : null, n.id).run();
  }
}

async function pushTo(env, ph, payload) {
  const status = await sendPush(JSON.parse(ph.push), payload, env).catch((e) => (console.error(e), 0));
  if (status === 404 || status === 410) await env.DB.prepare('UPDATE devices SET push=NULL WHERE id=?').bind(ph.id).run();
}

const DEFAULT_NAG = 60;
function outSettings(rows) {
  const s = Object.fromEntries(rows.map((r) => [r.k, r.v]));
  return { nag: s.nag != null ? Number(s.nag) : DEFAULT_NAG };
}
async function nagMinutes(env) {
  return outSettings((await env.DB.prepare('SELECT k, v FROM settings').all()).results).nag;
}

function notePayload(n, names, title) {
  const atts = JSON.parse(n.attachments || '[]');
  const link = n.link ? JSON.parse(n.link) : null;
  const from = names[n.from_device] || 'αλλο';
  let body = n.text.trim();
  if (link?.title) body = body.replace(link.url, '').trim() || link.title;
  if (!body && atts.length) body = atts.every((a) => a.type?.startsWith('image/')) ? `\u{1F4F7} ${atts.length > 1 ? atts.length + ' photos' : 'Photo'}` : `\u{1F4CE} ${atts[0].name}`;
  return {
    id: n.id,
    title: title || (n.remind_at ? 'Reminder' : `From ${from}`),
    body: body.slice(0, 200) || 'New note',
  };
}

// ---------------------------------------------------------------- links

function firstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,!?;:]+$/, '') : null;
}

async function fetchLinkMeta(env, id, url) {
  const meta = { url };
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; allo-inbox/1.0; link preview)', accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
    });
    meta.host = new URL(res.url || url).hostname.replace(/^www\./, '');
    if ((res.headers.get('content-type') || '').includes('text/html')) {
      let title = '';
      const rw = new HTMLRewriter()
        .on('meta', {
          element(el) {
            const k = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
            const v = el.getAttribute('content');
            if (!v) return;
            if (k === 'og:title' || k === 'twitter:title') meta.title ||= v;
            if (k === 'og:site_name') meta.site ||= v;
            if (k === 'og:description' || k === 'description') meta.desc ||= v.slice(0, 240);
            if (k === 'og:image' || k === 'twitter:image') {
              try { meta.image ||= new URL(v, res.url || url).href; } catch {}
            }
          },
        })
        .on('title', { text(t) { title += t.text; } });
      await rw.transform(res).arrayBuffer();
      meta.title ||= title.trim().slice(0, 200) || undefined;
    }
  } catch (e) {
    try { meta.host = new URL(url).hostname.replace(/^www\./, ''); } catch {}
  }
  await env.DB.prepare('UPDATE notes SET link=?, updated_at=? WHERE id=?').bind(JSON.stringify(meta), Date.now(), id).run();
}

// ---------------------------------------------------------------- pairing

async function pairClaim(req, env) {
  const { code } = await req.json().catch(() => ({}));
  const now = Date.now();
  const row = code && await env.DB.prepare('SELECT * FROM pair_codes WHERE code=? AND expires > ?').bind(String(code), now).first();
  if (!row) {
    await env.DB.batch([
      env.DB.prepare('UPDATE pair_codes SET fails = fails + 1'),
      env.DB.prepare('DELETE FROM pair_codes WHERE fails >= 8 OR expires < ?').bind(now),
    ]);
    return fail('That code is wrong or expired.', 403);
  }
  await env.DB.prepare('DELETE FROM pair_codes WHERE code=?').bind(row.code).run();
  return json({ key: env.APP_KEY });
}

// ---------------------------------------------------------------- iOS Shortcuts

async function quick(req, env, ctx) {
  let text = '', to = '', when = '';
  const files = [];
  const ct = req.headers.get('content-type') || '';
  if (ct.includes('multipart/form-data') || ct.includes('x-www-form-urlencoded')) {
    const f = await req.formData();
    text = f.get('text') || '';
    to = f.get('to') || '';
    when = f.get('when') || '';
    for (const k of ['file', 'photo', 'image']) for (const v of f.getAll(k)) if (v && typeof v !== 'string') files.push(v);
    if (typeof text !== 'string') text = await text.text(); // Shortcuts sometimes sends text as a file part
    if (typeof to !== 'string') to = await to.text();
    if (typeof when !== 'string') when = await when.text();
  } else if (ct.includes('json')) {
    const b = await req.json();
    text = b.text || ''; to = b.to || ''; when = b.when || '';
  } else {
    text = await req.text();
  }
  // Shared links/text can arrive as small text "files": use them as the note text instead.
  for (const f of [...files]) {
    if ((f.type || '').startsWith('text/') && f.size < 20000) {
      files.splice(files.indexOf(f), 1);
      if (!String(text).trim()) text = await f.text();
    }
  }

  const attachments = [];
  for (const f of files) attachments.push(await storeFile(env, await f.arrayBuffer(), f.name || 'file', f.type || 'application/octet-stream'));

  const devices = (await devicesQ(env).all()).results;
  const targets = resolveTargets(String(to), devices);
  const remind_at = parseWhen(String(when));
  const from = req.headers.get('x-device') || devices.find((d) => d.kind === 'phone')?.id || null;
  if (!String(text).trim() && !attachments.length) return fail('Nothing to send.');
  const note = await createNote(env, ctx, { text: String(text), targets, remind_at, attachments, from });

  const where = note.targets.includes('all') ? 'everywhere' : note.targets.map((id) => devices.find((d) => d.id === id)?.name).filter(Boolean).join(' + ');
  const whenTxt = note.remind_at ? ' · ' + fmtAms(note.remind_at) : '';
  return json({ ok: true, id: note.id, message: `Sent to ${where}${whenTxt}` });
}

function resolveTargets(to, devices) {
  const tokens = to.toLowerCase().split(/[,+&\n]| and /).map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) return ['all'];
  const ids = new Set();
  for (const t of tokens) {
    if (['all', 'everywhere', 'everything', 'alles'].includes(t)) return ['all'];
    const byName = devices.filter((d) => d.name.toLowerCase() === t);
    if (byName.length) { byName.forEach((d) => ids.add(d.id)); continue; }
    if (['phone', 'iphone', 'telefoon'].includes(t)) devices.filter((d) => d.kind === 'phone').forEach((d) => ids.add(d.id));
    else if (['pc', 'pcs', 'computer', 'computers', 'desktop'].includes(t)) devices.filter((d) => d.kind === 'pc').forEach((d) => ids.add(d.id));
    else devices.filter((d) => d.name.toLowerCase().includes(t)).forEach((d) => ids.add(d.id));
  }
  return ids.size ? [...ids] : ['all'];
}
