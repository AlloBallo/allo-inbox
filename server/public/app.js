/* αλλο inbox: one UI for the iPhone web app and the Windows app. */
(() => {
'use strict';

// ------------------------------------------------------------------ platform
const D = window.desktop || null;                       // set by the Windows app's preload
let BASE = D ? (D.base || '') : ''; // the web app talks to its own server; the Windows app asks once
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const MOBILE = IOS || /Android/i.test(navigator.userAgent);
const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (D) document.documentElement.classList.add('desk');

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('allo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('allo.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('allo.' + k); } catch {} },
};

const cfg = { key: LS.get('key'), device: LS.get('device') };
if (D && !cfg.key && D.seed && D.seed.key) { cfg.key = D.seed.key; LS.set('key', cfg.key); }

const state = {
  notes: new Map((LS.get('cache', []) || []).map((n) => [n.id, n])),
  devices: LS.get('devices', []) || [],
  settings: LS.get('settings', { nag: 60 }) || { nag: 60 },
  since: LS.get('since', 0) || 0,
  view: 'now',
  showElsewhere: false,
  skew: 0,
  online: true,
  sig: '',
  flash: null,
};

// ------------------------------------------------------------------ tiny DOM helper
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const $ = (s, r = document) => r.querySelector(s);

const P = {
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4L15 6.9"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5L4 12z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z"/><path d="M14 3v5h5"/>',
  link: '<path d="M14 5h5v5M19 5l-8 8M17 14v4a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2h4"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 004 0"/>',
  minus: '<path d="M5 12h14"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
};
const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = P[n]; return s; };

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), ms);
}

// ------------------------------------------------------------------ api
async function api(path, { method = 'GET', body, headers = {}, raw = false, noDevice = false } = {}) {
  const hd = { Authorization: 'Bearer ' + cfg.key, ...headers };
  if (cfg.device && !noDevice) hd['X-Device'] = cfg.device.id;
  let b = body;
  if (body != null && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) { hd['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(BASE + path, { method, headers: hd, body: b });
  if (r.status === 401 && cfg.key) { signOut('This device was disconnected.'); throw new Error('unauthorized'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Something went wrong (' + r.status + ')');
  return raw ? r : r.json();
}

const blobUrls = new Map();
function fileUrl(key) {
  if (!blobUrls.has(key)) {
    blobUrls.set(key, api('/api/files/' + key, { raw: true }).then((r) => r.blob()).then((b) => URL.createObjectURL(b)).catch((e) => { blobUrls.delete(key); throw e; }));
  }
  return blobUrls.get(key);
}

// ------------------------------------------------------------------ helpers
const now = () => Date.now() + state.skew;
const me = () => cfg.device && cfg.device.id;
const forMe = (n) => n.targets.includes('all') || n.targets.includes(me());
const isLater = (n) => n.remind_at && n.remind_at > now();
const devName = (id) => (state.devices.find((d) => d.id === id) || {}).name || (id ? 'removed device' : 'Shortcut');
const devIcon = (d) => (d && d.kind === 'phone' ? 'phone' : 'pc');

function fmtWhen(ms, { future = false } = {}) {
  const d = new Date(ms);
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const diff = Math.floor((new Date(d).setHours(0, 0, 0, 0) - day0) / 864e5);
  if (diff === 0) return future ? 'today ' + t : t;
  if (diff === 1) return 'tomorrow ' + t;
  if (diff === -1) return 'yesterday ' + t;
  if (diff > 1 && diff < 7) return d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + t;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (future ? ' ' + t : '');
}
function fmtSize(b) { return b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'; }
function ago(ms) {
  if (!ms) return 'never';
  const s = (now() - ms) / 1000;
  if (s < 600) return 'online';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}
function targetLabel(t) {
  if (t.includes('all')) return 'everywhere';
  return t.map(devName).join(' + ');
}
function preview(n) {
  let s = (n.text || '').trim();
  if (n.link && n.link.title) s = s.replace(n.link.url, '').trim() || n.link.title;
  if (!s && n.attachments.length) s = n.attachments.every((a) => a.type.startsWith('image/')) ? (n.attachments.length > 1 ? n.attachments.length + ' photos' : 'Photo') : n.attachments[0].name;
  return s.slice(0, 200) || 'New note';
}

function presets() {
  const t = new Date(now());
  const at = (dayOff, hh, mm = 0) => { const d = new Date(t); d.setDate(d.getDate() + dayOff); d.setHours(hh, mm, 0, 0); return d.getTime(); };
  const tonight = t.getHours() < 19 ? at(0, 20) : at(1, 20);
  const nextMon = (() => { const d = new Date(t); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); return d.getTime(); })();
  return [
    { label: 'In 1 hour', at: now() + 3600e3 },
    { label: 'In 3 hours', at: now() + 3 * 3600e3 },
    { label: t.getHours() < 19 ? 'Tonight' : 'Tomorrow evening', at: tonight, sub: '20:00' },
    { label: 'Tomorrow morning', at: at(1, 9), sub: '09:00' },
    { label: 'Monday', at: nextMon, sub: '09:00' },
  ];
}
function toLocalInput(ms) { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); }

// ------------------------------------------------------------------ sync
let syncing = false;
async function sync(full = false) {
  if (syncing || !cfg.key || !cfg.device) return;
  syncing = true;
  try {
    const since = full ? 0 : Math.max(0, state.since - 3000);
    const r = await api('/api/sync?since=' + since);
    state.skew = r.now - Date.now();
    if (!since) state.notes.clear();
    for (const n of r.notes) { if (n.deleted) state.notes.delete(n.id); else state.notes.set(n.id, n); }
    state.devices = r.devices;
    if (r.settings) { state.settings = r.settings; LS.set('settings', r.settings); }
    state.since = r.now;
    if (!r.devices.find((d) => d.id === me())) return signOut('This device was removed from your inbox.');
    const d = r.devices.find((x) => x.id === me());
    if (d && d.name !== cfg.device.name) { cfg.device.name = d.name; LS.set('device', cfg.device); }
    const cutoff = now() - 30 * 864e5;
    for (const [id, n] of state.notes) if (n.done_at && n.done_at < cutoff) state.notes.delete(id);
    LS.set('cache', [...state.notes.values()]);
    LS.set('devices', state.devices);
    LS.set('since', state.since);
    setOnline(true);
  } catch (e) {
    if (e.message !== 'unauthorized') setOnline(false);
  } finally {
    syncing = false;
  }
  render();
  checkAlerts();
}
function setOnline(v) {
  if (state.online === v) return;
  state.online = v;
  const c = $('.devchip');
  if (c) c.classList.toggle('off', !v);
}

// Apply a server answer locally right away, then let sync catch up.
function upsert(n) { if (n) { state.notes.set(n.id, n); LS.set('cache', [...state.notes.values()]); render(true); } }

// ------------------------------------------------------------------ desktop alerts
// One entry per note + reminder time, holding when this PC last alerted about it.
const alertKey = (n) => n.id + ':' + (n.remind_at || 0);
function markSeen(n) {
  if (!D || !n) return;
  const seen = LS.get('alerted', null);
  if (seen) { seen[alertKey(n)] = now(); seen[alertKey(n) + ':set'] = now(); LS.set('alerted', seen); }
}

function checkAlerts() {
  if (!D || !cfg.device) return;
  let seen = LS.get('alerted', null);
  const t = now();
  const nag = (state.settings.nag || 0) * 60e3;
  const due = [...state.notes.values()].filter((n) => !n.done_at && forMe(n) && !(n.remind_at && n.remind_at > t));
  const upcoming = [...state.notes.values()].filter((n) => !n.done_at && forMe(n) && n.remind_at && n.remind_at > t);
  if (seen === null) {
    seen = {};
    for (const n of due) seen[alertKey(n)] = t;
    for (const n of upcoming) seen[alertKey(n) + ':set'] = t;
    LS.set('alerted', seen);
    return;
  }
  let changed = false;

  // A reminder another device just scheduled for this PC: quiet heads-up now, the panel opens when it's due.
  for (const n of upcoming) {
    const sk = alertKey(n) + ':set';
    if (seen[sk]) continue;
    seen[sk] = t; changed = true;
    if (n.from_device === me()) continue;
    D.notify({ id: n.id, title: 'Reminder set for ' + fmtWhen(n.remind_at, { future: true }), body: preview(n), popup: false });
  }
  for (const n of due) {
    const last = seen[alertKey(n)];
    let title = null;
    if (!last) {
      seen[alertKey(n)] = t; changed = true;
      const mine = !n.remind_at && n.from_device === me();
      const fresh = n.remind_at || t - n.created_at < 864e5; // missed reminders always fire, however late
      if (!mine && fresh) title = !n.remind_at ? 'From ' + devName(n.from_device) : t - n.remind_at > 10 * 60e3 ? 'Missed reminder · was due ' + fmtWhen(n.remind_at) : 'Reminder';
    } else if (n.remind_at && nag && t - last >= nag) {
      seen[alertKey(n)] = t; changed = true;
      title = 'Still to do · was due ' + fmtWhen(n.remind_at);
    }
    if (title) {
      D.notify({ id: n.id, title, body: preview(n) });
      state.flash = n.id;
      if (state.view !== 'now') state.view = 'now';
      render(true);
    }
  }
  if (changed) {
    for (const [kk, v] of Object.entries(seen)) if (v < t - 40 * 864e5) delete seen[kk];
    LS.set('alerted', seen);
  }
  planNextTick(seen, nag);
}

// Wake up exactly when the next reminder (or repeat) is due instead of waiting for the next poll.
let nextTick = null;
function planNextTick(seen, nag) {
  clearTimeout(nextTick);
  const t = now();
  let next = Infinity;
  for (const n of state.notes.values()) {
    if (n.done_at || !forMe(n) || !n.remind_at) continue;
    if (n.remind_at > t) next = Math.min(next, n.remind_at);
    else if (nag && seen && seen[alertKey(n)]) next = Math.min(next, seen[alertKey(n)] + nag);
  }
  if (next < Infinity) nextTick = setTimeout(() => { render(); checkAlerts(); }, Math.min(Math.max(next - t + 250, 250), 2 ** 31 - 1));
}

// ------------------------------------------------------------------ render
function lists() {
  const all = [...state.notes.values()];
  const active = all.filter((n) => !n.done_at && !isLater(n));
  const byDue = (a, b) => (b.remind_at || b.created_at) - (a.remind_at || a.created_at);
  return {
    now: active.filter(forMe).sort(byDue),
    elsewhere: active.filter((n) => !forMe(n)).sort(byDue),
    later: all.filter((n) => !n.done_at && isLater(n)).sort((a, b) => a.remind_at - b.remind_at),
    done: all.filter((n) => n.done_at).sort((a, b) => b.done_at - a.done_at),
  };
}

function render(force = false) {
  if (!cfg.key || !cfg.device) return renderSetup();
  const L = lists();
  const sig = JSON.stringify([state.view, state.showElsewhere, state.online, state.devices.map((d) => d.id + d.name),
    ...['now', 'elsewhere', 'later', 'done'].map((k) => L[k].map((n) => n.id + n.updated_at))]);
  if (!force && sig === state.sig && $('.list')) return;
  state.sig = sig;

  const app = $('#app');
  const scroll = window.scrollY;
  app.replaceChildren(
    topBar(),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' },
      segBtn('now', 'Now', L.now.length), segBtn('later', 'Later', L.later.length), segBtn('done', 'Done', null)),
    listView(L),
    h('button', { class: 'fab', onclick: () => compose() }, h('span', {}, 'New note…'), h('div', { class: 'go' }, icon('plus'))),
  );
  window.scrollTo(0, scroll);
  if (D) D.setCount(L.now.length);
  if (!D && 'setAppBadge' in navigator) (L.now.length ? navigator.setAppBadge(L.now.length) : navigator.clearAppBadge()).catch(() => {});
  if (state.flash) {
    const el = document.querySelector(`[data-id="${state.flash}"]`);
    if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    state.flash = null;
  }
}

function topBar() {
  const d = cfg.device;
  return h('header', { class: 'top' },
    h('a', { class: 'wordmark', href: '#', onclick: (e) => { e.preventDefault(); state.view = 'now'; render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
      h('b', {}, 'αλλο'), h('span', {}, 'inbox')),
    h('div', { class: 'grow' }),
    h('span', { class: 'devchip' + (state.online ? '' : ' off'), title: state.online ? 'Connected' : 'Offline, retrying' }, h('i', { class: 'dot' }), d.name),
    D && h('button', { class: 'iconbtn' + (D.prefs().top ? ' on' : ''), title: 'Keep on top', 'aria-label': 'Keep window on top', onclick: (e) => { const v = !D.prefs().top; D.setPref('top', v); e.currentTarget.classList.toggle('on', v); } }, icon('pin')),
    h('button', { class: 'iconbtn', title: 'Settings', 'aria-label': 'Settings', onclick: settings }, icon('gear')),
    D && h('button', { class: 'iconbtn', title: 'Hide to tray', 'aria-label': 'Hide window', onclick: () => D.hide() }, icon('minus')),
  );
}

function segBtn(v, label, n) {
  return h('button', { 'aria-pressed': String(state.view === v), onclick: () => { state.view = v; render(true); window.scrollTo(0, 0); } },
    label, n ? h('span', { class: 'n' }, n) : null);
}

function listView(L) {
  const box = h('main', { class: 'list' });
  if (state.view === 'now') {
    if (!L.now.length) box.append(empty('Nothing pinned.', D ? 'Notes you send to this PC stay here until you tick them off' : 'Send yourself a note, a photo or a link'));
    L.now.forEach((n) => box.append(card(n)));
    if (L.elsewhere.length) {
      box.append(h('div', { class: 'eyebrow' }, h('span', {}, `${L.elsewhere.length} on other devices`),
        h('button', { onclick: () => { state.showElsewhere = !state.showElsewhere; render(true); } }, state.showElsewhere ? 'Hide' : 'Show')));
      if (state.showElsewhere) L.elsewhere.forEach((n) => box.append(card(n, { dim: true })));
    }
  } else if (state.view === 'later') {
    if (!L.later.length) box.append(empty('No reminders set.', 'Pick a time when you send a note, or tap Later on one'));
    L.later.forEach((n) => box.append(card(n)));
  } else {
    if (!L.done.length) box.append(empty('Nothing done yet.', 'Finished notes stay here for 30 days'));
    L.done.forEach((n) => box.append(card(n, { done: true })));
  }
  return box;
}

function empty(big, small) {
  return h('div', { class: 'empty' }, h('p', { class: 'big' }, big), h('div', { class: 'eyebrow' }, small));
}

function richText(text, hideUrl) {
  const frag = document.createDocumentFragment();
  const re = /https?:\/\/[^\s<>"']+/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const url = m[0].replace(/[).,!?;:]+$/, '');
    frag.append(text.slice(last, m.index));
    if (url !== hideUrl) {
      let pretty = url.replace(/^https?:\/\/(www\.)?/, '');
      if (pretty.length > 48) pretty = pretty.slice(0, 46) + '…';
      frag.append(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, pretty));
    }
    last = m.index + url.length;
  }
  frag.append(text.slice(last));
  return frag;
}

function card(n, { dim = false, done = false } = {}) {
  const later = isLater(n);
  const link = n.link && n.link.url ? n.link : null;
  const text = (n.text || '').trim();
  const onlyLink = link && link.title && text === link.url;

  const el = h('article', { class: 'card' + (dim ? ' dim' : '') + (done ? ' donecard' : ''), 'data-id': n.id });
  if (text && !onlyLink) el.append(h('div', { class: 'txt' }, richText(text, link && link.title && text.endsWith(link.url) ? link.url : null)));

  // attachments
  const imgs = n.attachments.filter((a) => a.type.startsWith('image/'));
  const files = n.attachments.filter((a) => !a.type.startsWith('image/'));
  if (imgs.length) {
    const g = h('div', { class: 'atts' + (imgs.length === 1 ? ' one' : '') });
    for (const a of imgs) {
      const b = h('button', { class: 'thumb loading', 'aria-label': 'Open photo' });
      fileUrl(a.key).then((u) => { b.classList.remove('loading'); b.append(h('img', { src: u, alt: a.name, loading: 'lazy' })); b.onclick = () => viewer(u, a); }).catch(() => b.classList.remove('loading'));
      g.append(b);
    }
    el.append(g);
  }
  for (const a of files) {
    el.append(h('button', { class: 'file', onclick: () => openFile(a) }, icon('file'), h('span', { class: 'nm' }, a.name), h('span', { class: 'sz' }, fmtSize(a.size)), icon('down')));
  }
  if (link && (link.title || link.host)) {
    const lc = h('a', { class: 'linkcard', href: link.url, target: '_blank', rel: 'noopener noreferrer' });
    if (link.image) lc.append(h('img', { src: link.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }));
    lc.append(h('div', { class: 'lc' },
      h('div', { class: 'host' }, icon('link'), link.site || link.host || ''),
      h('div', { class: 'ttl' }, link.title || link.url),
      link.desc ? h('div', { class: 'ds' }, link.desc) : null));
    el.append(lc);
  }

  // meta line
  const meta = h('div', { class: 'meta' });
  if (later) meta.append(h('span', { class: 'tag when' }, icon('bell'), fmtWhen(n.remind_at, { future: true })));
  else if (n.remind_at && !done && now() - n.remind_at > 60e3) meta.append(h('span', { class: 'tag overdue' }, icon('bell'), 'due ' + fmtWhen(n.remind_at)));
  meta.append(h('span', { class: 'tag' }, 'from ' + devName(n.from_device)));
  meta.append(h('span', {}, '·'), h('span', {}, done ? 'done ' + fmtWhen(n.done_at) : fmtWhen(n.remind_at && !later ? n.remind_at : n.created_at)));
  if (!n.targets.includes('all') || later || dim) meta.append(h('span', {}, '→ ' + targetLabel(n.targets)));
  el.append(meta);

  // actions
  const act = h('div', { class: 'actions' });
  if (done) {
    act.append(
      h('button', { class: 'pill', onclick: () => patch(n, { done: false }, 'Back in your inbox') }, icon('undo'), 'Restore'),
      h('div', { class: 'grow' }),
      h('button', { class: 'pill ghost danger', onclick: () => remove(n) }, icon('trash'), 'Delete'));
  } else if (later) {
    act.append(
      h('button', { class: 'pill', onclick: () => patch(n, { remind_at: now() }, 'Moved to Now') }, 'Show now'),
      h('button', { class: 'pill', onclick: () => snooze(n) }, icon('clock'), 'Change'),
      h('div', { class: 'grow' }),
      h('button', { class: 'pill ghost', 'aria-label': 'More', onclick: () => more(n) }, icon('dots')));
  } else {
    act.append(
      h('button', { class: 'pill ok', onclick: () => patch(n, { done: true }, 'Done ✓') }, icon('check'), 'Done'),
      h('button', { class: 'pill', onclick: () => snooze(n) }, icon('clock'), 'Later'),
      h('div', { class: 'grow' }),
      h('button', { class: 'pill ghost', 'aria-label': 'More', onclick: () => more(n) }, icon('dots')));
  }
  el.append(act);
  return el;
}

async function patch(n, body, msg) {
  try {
    const note = (await api('/api/notes/' + n.id, { method: 'PATCH', body })).note;
    markSeen(note); // you did this on this PC, no need to alert yourself
    upsert(note);
    if (msg) toast(msg);
  }
  catch (e) { toast(e.message); }
}
async function remove(n) {
  try { await api('/api/notes/' + n.id, { method: 'DELETE' }); state.notes.delete(n.id); LS.set('cache', [...state.notes.values()]); render(true); toast('Deleted'); }
  catch (e) { toast(e.message); }
}
async function openFile(a) {
  try {
    const u = await fileUrl(a.key);
    const link = h('a', { href: u, download: a.name });
    document.body.append(link); link.click(); link.remove();
  } catch (e) { toast('Could not open the file'); }
}

function viewer(url, a) {
  const close = () => { v.remove(); removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const v = h('div', { class: 'viewer', onclick: (e) => { if (e.target === v) close(); } },
    h('img', { src: url, alt: a.name }),
    h('button', { class: 'iconbtn vclose', 'aria-label': 'Close', onclick: close }, icon('x')),
    h('div', { class: 'vbar' }, h('button', { class: 'pill', onclick: () => openFile(a) }, icon('down'), 'Save')));
  addEventListener('keydown', esc);
  document.body.append(v);
}

// ------------------------------------------------------------------ sheets
function sheet(title, ...content) {
  const root = $('#sheet-root');
  const close = () => {
    scrim.classList.add('out'); box.classList.add('out');
    removeEventListener('keydown', esc);
    setTimeout(() => { scrim.remove(); box.remove(); }, 220);
  };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const scrim = h('div', { class: 'scrim', onclick: close });
  const box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'grab' }),
    h('h2', {}, h('span', { class: 'grow' }, title), h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('x'))),
    ...content);
  addEventListener('keydown', esc);
  root.append(scrim, box);
  return { close, box };
}

function targetChips(selected) {
  let sel = new Set(selected.includes('all') ? ['all'] : selected);
  const wrap = h('div', { class: 'chips' });
  const draw = () => {
    wrap.replaceChildren(
      chip('Everywhere', 'globe', sel.has('all'), () => { sel = new Set(['all']); draw(); }),
      ...state.devices.map((d) => chip(d.name + (d.id === me() ? ' (this)' : ''), devIcon(d), sel.has(d.id), () => {
        sel.delete('all');
        sel.has(d.id) ? sel.delete(d.id) : sel.add(d.id);
        if (!sel.size) sel.add('all');
        draw();
      })),
    );
  };
  draw();
  return { el: wrap, value: () => [...sel] };
}
function chip(label, ic, on, fn) {
  return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!!on), onclick: fn }, ic ? icon(ic) : null, label);
}

// --- compose
function compose(initialFiles = []) {
  const staged = []; // {file, status:'busy'|'ok'|'err', meta, el}
  let when = null;
  const ta = h('textarea', { class: 'field', placeholder: 'What do you need to remember?', 'aria-label': 'Note' });
  const stagedEl = h('div', { class: 'staged' });
  const picker = h('input', { type: 'file', multiple: true, class: 'sr', onchange: (e) => { addFiles([...e.target.files]); e.target.value = ''; } });
  const targets = targetChips(LS.get('lastTargets', ['all']).filter((t) => t === 'all' || state.devices.some((d) => d.id === t)));
  const pickIn = h('input', { type: 'datetime-local', class: 'field', style: 'display:none;margin-top:8px', onchange: () => { when = new Date(pickIn.value).getTime() || null; } });
  const whenChips = h('div', { class: 'chips' });
  const opts = [{ label: 'Now', at: null }, ...presets().slice(0, 4).map((p) => ({ ...p, label: p.label.replace(' morning', '').replace(' evening', ' eve') })), { label: 'Pick…', pick: true }];
  let whenIdx = 0;
  const drawWhen = () => whenChips.replaceChildren(...opts.map((o, i) => chip(o.label + (o.sub ? ' ' + o.sub : ''), i === 0 ? null : (o.pick ? 'clock' : null), i === whenIdx, () => {
    whenIdx = i;
    if (o.pick) { pickIn.style.display = ''; pickIn.value = pickIn.value || toLocalInput(now() + 3600e3); when = new Date(pickIn.value).getTime(); pickIn.focus(); }
    else { pickIn.style.display = 'none'; when = o.at; }
    drawWhen();
  })));
  drawWhen();

  const sendBtn = h('button', { class: 'pill primary big', onclick: send }, icon('send'), 'Send');
  const updateBtn = () => { sendBtn.disabled = staged.some((s) => s.status === 'busy'); };

  function addFiles(files) {
    for (const f of files) {
      const s = { file: f, status: 'busy' };
      const rm = h('button', { class: 'x', 'aria-label': 'Remove', onclick: () => { staged.splice(staged.indexOf(s), 1); s.el.remove(); updateBtn(); } }, icon('x'));
      s.el = h('div', { class: 'st busy' }, f.type.startsWith('image/') ? h('img', { src: URL.createObjectURL(f), alt: '' }) : f.name.slice(0, 24), rm);
      stagedEl.append(s.el);
      staged.push(s);
      upload(f).then((meta) => { s.meta = meta; s.status = 'ok'; s.el.classList.remove('busy'); })
        .catch((e) => { s.status = 'err'; s.el.classList.remove('busy'); s.el.style.borderColor = 'var(--down)'; toast(e.message); })
        .finally(updateBtn);
    }
    updateBtn();
  }

  async function send() {
    const text = ta.value.trim();
    const atts = staged.filter((s) => s.status === 'ok').map((s) => s.meta);
    if (!text && !atts.length) { ta.focus(); return; }
    sendBtn.disabled = true;
    const tg = targets.value();
    LS.set('lastTargets', tg);
    try {
      const r = await api('/api/notes', { method: 'POST', body: { text, targets: tg, remind_at: when, attachments: atts } });
      sh.close();
      upsert(r.note);
      const at = r.note.remind_at;
      toast(at ? 'Reminder set for ' + fmtWhen(at, { future: true }) : 'Sent to ' + targetLabel(r.note.targets));
      if (at && state.view === 'now') { state.view = 'later'; render(true); }
    } catch (e) { toast(e.message); sendBtn.disabled = false; }
  }

  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.45) + 'px'; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
  ta.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });

  const sh = sheet('New note',
    ta, stagedEl, picker,
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'pill', type: 'button', onclick: () => picker.click() }, icon('clip'), 'Photo or file'),
      h('div', { class: 'grow' }),
      D ? h('span', { class: 'eyebrow' }, 'Ctrl+Enter') : null),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Send to'), targets.el),
    h('section', {}, h('div', { class: 'eyebrow' }, 'When'), whenChips, pickIn),
    h('section', {}, sendBtn));
  if (initialFiles.length) addFiles(initialFiles);
  setTimeout(() => ta.focus(), MOBILE ? 50 : 120);
}

async function shrink(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size <= 3e6) return file;
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.87));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
async function upload(f) {
  f = await shrink(f);
  if (f.size > 24e6) throw new Error(f.name + ' is too big (max 24 MB)');
  const name = f.name || 'file';
  return api('/api/files', { method: 'POST', body: f, headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(name) } });
}

// --- later / reminder
function snooze(n) {
  const pickIn = h('input', { type: 'datetime-local', class: 'field', value: toLocalInput(n.remind_at && n.remind_at > now() ? n.remind_at : now() + 3600e3) });
  const set = (at) => { sh.close(); patch(n, { remind_at: at }, 'Reminder set for ' + fmtWhen(at, { future: true })); };
  const sh = sheet('Remind me',
    h('div', { class: 'menu' }, ...presets().map((p) => h('button', { onclick: () => set(p.at) }, icon('clock'), p.label, h('span', { class: 'sub' }, p.sub || fmtWhen(p.at, { future: true }))))),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Pick a time'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, pickIn), h('button', { class: 'pill primary', onclick: () => { const t = new Date(pickIn.value).getTime(); if (t > now()) set(t); else toast('Pick a time in the future'); } }, 'Set'))),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Remind on'), (() => {
      const t = targetChips(n.targets);
      t.el.addEventListener('click', () => setTimeout(() => { const v = t.value(); if (JSON.stringify(v) !== JSON.stringify(n.targets)) patch(n, { targets: v }); }, 0));
      return t.el;
    })()));
}

function more(n) {
  const sh = sheet('Note',
    h('div', { class: 'menu' },
      h('button', { onclick: () => { sh.close(); editText(n); } }, icon('edit'), 'Edit text'),
      h('button', { onclick: () => { sh.close(); sendTo(n); } }, icon('send'), 'Send to…', h('span', { class: 'sub' }, targetLabel(n.targets))),
      n.text ? h('button', { onclick: async () => { sh.close(); try { await navigator.clipboard.writeText(n.text); toast('Copied'); } catch { toast('Could not copy'); } } }, icon('copy'), 'Copy text') : null,
      h('button', { onclick: () => { sh.close(); patch(n, { done: true }, 'Done ✓'); } }, icon('check'), 'Mark done'),
      h('button', { class: 'danger', onclick: () => { sh.close(); remove(n); } }, icon('trash'), 'Delete')));
}
function editText(n) {
  const ta = h('textarea', { class: 'field' });
  ta.value = n.text;
  const sh = sheet('Edit note', ta, h('section', {}, h('button', { class: 'pill primary big', onclick: () => { sh.close(); patch(n, { text: ta.value }, 'Saved'); } }, 'Save')));
  setTimeout(() => ta.focus(), 100);
}
function sendTo(n) {
  const t = targetChips(n.targets);
  const sh = sheet('Send to', t.el, h('section', {}, h('button', { class: 'pill primary big', onclick: () => { sh.close(); patch(n, { targets: t.value() }, 'Sent to ' + targetLabel(t.value())); } }, 'Save')));
}

// --- settings
function settings() {
  const d = cfg.device;
  const nameIn = h('input', { class: 'field', value: d.name, maxlength: 40, onchange: async () => {
    const v = nameIn.value.trim(); if (!v) return;
    try { await api('/api/devices/' + d.id, { method: 'PATCH', body: { name: v } }); d.name = v; LS.set('device', d); await sync(); toast('Renamed'); } catch (e) { toast(e.message); }
  } });

  const pushBox = h('div', { class: 'stack' });
  const pairBox = h('div', { class: 'stack' }, h('button', { class: 'pill', onclick: pair }, icon('plus'), 'Show a pairing code'));
  const keyBox = h('div', { class: 'stack' }, h('button', { class: 'pill', onclick: showShortcut }, icon('phone'), 'Show Shortcut details'));

  async function pair() {
    try {
      const r = await api('/api/pair/start', { method: 'POST' });
      const left = h('span', {});
      const tick = () => { const s = Math.max(0, Math.round((r.expires - now()) / 1000)); left.textContent = s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'expired'; if (!s) clearInterval(iv); };
      const iv = setInterval(tick, 1000); tick();
      pairBox.replaceChildren(h('div', { class: 'code' }, r.code),
        h('p', { class: 'note-s' }, 'Open ', h('b', {}, BASE || location.origin), ' on the new device and type this code. Expires in ', left, '.'));
    } catch (e) { toast(e.message); }
  }
  function showShortcut() {
    const base = (BASE || location.origin) + '/api/quick';
    const copy = (v) => h('button', { class: 'iconbtn', 'aria-label': 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(v); toast('Copied'); } catch { toast('Could not copy'); } } }, icon('copy'));
    keyBox.replaceChildren(
      h('p', { class: 'note-s' }, 'For the iPhone Action button and Share Sheet shortcuts. Keep the key private: anyone with it can read your inbox.'),
      h('div', { class: 'kv' }, h('span', {}, base), copy(base)),
      h('div', { class: 'kv' }, h('span', {}, 'Bearer ' + cfg.key), copy('Bearer ' + cfg.key)));
  }

  async function drawPush() {
    if (D) return pushBox.replaceChildren(h('p', { class: 'note-s' }, 'Windows notifications are on. New notes also pop the window up.'));
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) {
      return pushBox.replaceChildren(h('p', { class: 'note-s' }, IOS && !STANDALONE
        ? ['Add this app to your Home Screen first: tap ', h('b', {}, 'Share'), ' then ', h('b', {}, 'Add to Home Screen'), ', and open it from there.']
        : 'This browser can’t show notifications.'));
    }
    const mine = state.devices.find((x) => x.id === d.id);
    if (Notification.permission === 'granted' && mine && mine.has_push) {
      pushBox.replaceChildren(h('p', { class: 'note-s' }, h('b', {}, 'Notifications are on.'), ' Reminders reach this phone even when the app is closed.'),
        h('button', { class: 'pill', onclick: testPush }, icon('bell'), 'Send a test'));
    } else if (Notification.permission === 'denied') {
      pushBox.replaceChildren(h('p', { class: 'note-s' }, 'Notifications are blocked. Turn them on in iPhone Settings → Notifications → αλλο inbox.'));
    } else {
      pushBox.replaceChildren(h('button', { class: 'pill primary', onclick: async () => { await enablePush(true); drawPush(); } }, icon('bell'), 'Turn on notifications'));
    }
  }
  async function testPush() {
    try { await api('/api/notes', { method: 'POST', noDevice: true, body: { text: 'Test notification ✓ It works.', targets: [d.id] } }); toast('Sent, should arrive in a few seconds'); sync(); }
    catch (e) { toast(e.message); }
  }

  const devList = h('div', { class: 'menu' }, ...state.devices.map((x) => h('div', { class: 'dev' }, icon(devIcon(x)),
    h('div', { class: 'nm' }, h('div', {}, x.name), h('div', {}, x.id === d.id ? 'this device' : ago(x.last_seen) + (x.kind === 'phone' ? (x.has_push ? ' · alerts on' : ' · alerts off') : ''))),
    x.id === d.id ? null : h('button', { class: 'pill ghost danger', onclick: async () => {
      if (!confirm(`Remove ${x.name}? It will need a new pairing code to come back.`)) return;
      try { await api('/api/devices/' + x.id, { method: 'DELETE' }); await sync(); sh.close(); settings(); } catch (e) { toast(e.message); }
    } }, 'Remove'))));

  const deskPrefs = D ? h('section', {}, h('div', { class: 'eyebrow' }, 'Windows'),
    h('div', { class: 'menu' },
      toggle('Start with Windows', D.prefs().autostart, (v) => D.setPref('autostart', v)),
      toggle('Pop up when a note arrives', D.prefs().popup, (v) => D.setPref('popup', v)),
      toggle('Keep window on top', D.prefs().top, (v) => { D.setPref('top', v); render(true); }))) : null;

  const nagBox = h('div', { class: 'chips' });
  const drawNag = () => nagBox.replaceChildren(...[[0, 'Off'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [180, '3 hours']].map(([v, label]) =>
    chip(label, null, (state.settings.nag || 0) === v, async () => {
      try {
        const r = await api('/api/settings', { method: 'PATCH', body: { nag: v } });
        state.settings = r.settings; LS.set('settings', r.settings);
        drawNag();
        toast(v ? `Reminders repeat every ${label} until done` : 'Reminders ring once');
      } catch (e) { toast(e.message); }
    })));
  drawNag();

  const sh = sheet('Settings',
    h('section', {}, h('div', { class: 'eyebrow' }, 'This device'), nameIn),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Notifications'), pushBox),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Remind again until done'), nagBox,
      h('p', { class: 'note-s', style: 'margin-top:8px' }, 'If a reminder isn’t ticked off, it rings again on every device it was sent to. Missed reminders (device off) ring as soon as the device is back.')),
    deskPrefs,
    h('section', {}, h('div', { class: 'eyebrow' }, 'Your devices'), devList),
    h('section', {}, h('div', { class: 'eyebrow' }, 'Add a device'), pairBox),
    h('section', {}, h('div', { class: 'eyebrow' }, 'iPhone Shortcuts'), keyBox),
    h('section', {}, h('div', { class: 'row' }, h('span', { class: 'eyebrow grow' }, 'αλλο inbox · v1' + (D ? ' · ' + D.version : '')),
      h('button', { class: 'pill ghost danger', onclick: () => { if (confirm('Disconnect this device from your inbox?')) { api('/api/devices/' + d.id, { method: 'DELETE' }).catch(() => {}); signOut(); sh.close(); } } }, 'Disconnect'))));
  drawPush();
}
function toggle(label, on, fn) {
  const inp = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => fn(e.target.checked) });
  inp.checked = !!on;
  return h('label', { class: 'switch' }, h('span', {}, label), inp);
}

// ------------------------------------------------------------------ push (iPhone)
function b64ToU8(s) { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
async function enablePush(ask) {
  if (D || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    if (ask) { const p = await Notification.requestPermission(); if (p !== 'granted') { toast('Notifications were not allowed'); return; } }
    if (Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { key } = await api('/api/vapid');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
    }
    const json = JSON.stringify(sub.toJSON());
    const mine = state.devices.find((x) => x.id === me());
    if (ask || LS.get('pushSent') !== json || (mine && !mine.has_push)) {
      await api('/api/devices/' + me(), { method: 'PATCH', body: { push: sub.toJSON() } });
      LS.set('pushSent', json);
      await sync();
      if (ask) toast('Notifications on');
    }
  } catch (e) { if (ask) toast('Could not turn on notifications: ' + e.message); }
}

// ------------------------------------------------------------------ setup / pairing
function renderSetup() {
  const app = $('#app');
  const needKey = !cfg.key;
  const needBase = D && !BASE;
  const err = h('p', { class: 'err' });
  const baseIn = needBase ? h('input', { class: 'field', type: 'url', placeholder: 'https://allo-inbox.yourname.workers.dev', 'aria-label': 'Server address', autocomplete: 'url' }) : null;
  const codeIn = needKey ? h('input', { class: 'field codein', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '······', 'aria-label': 'Pairing code' }) : null;
  const guess = D ? (D.seed && D.seed.laptop ? 'Laptop' : 'PC') : (IOS ? 'iPhone' : MOBILE ? 'Phone' : 'Browser');
  const nameIn = h('input', { class: 'field', value: guess, maxlength: 40, 'aria-label': 'Device name' });
  const go = h('button', { class: 'pill primary big', onclick: connect }, 'Connect');

  async function connect() {
    err.textContent = '';
    go.disabled = true;
    try {
      if (needBase) {
        let u = baseIn.value.trim();
        if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
        const ok = u && D.setBase(u);
        if (!ok) throw new Error('Type your server address, like https://allo-inbox.yourname.workers.dev');
        BASE = ok;
      }
      if (needKey) {
        const code = codeIn.value.replace(/\D/g, '');
        if (code.length !== 6) throw new Error('Type the 6-digit code.');
        const r = await fetch(BASE + '/api/pair/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'That didn’t work. Try a new code.');
        cfg.key = j.key; LS.set('key', cfg.key);
      }
      const r = await api('/api/devices', { method: 'POST', body: { name: nameIn.value.trim() || guess, kind: D || !MOBILE ? 'pc' : 'phone' } });
      cfg.device = r.device; LS.set('device', cfg.device);
      LS.del('alerted'); LS.set('since', 0); state.since = 0;
      await sync(true);
      render(true);
      if (!D && STANDALONE) setTimeout(() => settings(), 400);
    } catch (e) {
      err.textContent = e.message === 'Failed to fetch' ? 'No connection. Check your internet.' : e.message;
      if (needKey && e.message !== 'Failed to fetch') { cfg.key = null; LS.del('key'); }
      go.disabled = false;
    }
  }
  if (codeIn) codeIn.addEventListener('input', () => { codeIn.value = codeIn.value.replace(/\D/g, '').slice(0, 6); });

  app.replaceChildren(h('div', { class: 'setup' },
    h('div', { class: 'wordmark' }, h('b', {}, 'αλλο'), h('span', {}, 'inbox')),
    h('div', { class: 'eyebrow' }, 'Notes · reminders · between devices'),
    h('div', { class: 'frame' }, h('i'), h('i'), h('i'), h('i'),
      needBase ? [h('label', { class: 'eyebrow' }, 'Server address'), baseIn,
        h('p', { class: 'note-s', style: 'margin:10px 0 18px' }, 'The address of your own αλλο inbox server (see the README).')] : null,
      needKey ? [h('label', { class: 'eyebrow' }, 'Pairing code'), codeIn,
        h('p', { class: 'note-s', style: 'margin:10px 0 18px' }, 'On your PC: open αλλο inbox → Settings → Show a pairing code.')] : null,
      h('label', { class: 'eyebrow' }, 'Name this device'), nameIn,
      err, go),
    !D && IOS && !STANDALONE ? h('p', { class: 'note-s', style: 'text-align:center;margin-top:24px' }, 'Tip: tap ', h('b', {}, 'Share → Add to Home Screen'), ' first, then open it from your Home Screen. That’s what makes notifications work.') : null));
  if (codeIn) setTimeout(() => codeIn.focus(), 200);
}

function signOut(msg) {
  for (const k of ['key', 'device', 'cache', 'devices', 'since', 'alerted', 'pushSent']) LS.del(k);
  // The Windows app keeps its built-in key unless the key itself stopped working.
  cfg.key = D && D.seed && D.seed.key && msg !== 'This device was disconnected.' ? D.seed.key : null;
  if (cfg.key) LS.set('key', cfg.key);
  cfg.device = null;
  state.notes.clear(); state.devices = []; state.since = 0;
  render(true);
  if (msg) toast(msg, 4000);
}

// ------------------------------------------------------------------ boot
function openNote(id) {
  if (!id) return;
  const n = state.notes.get(id);
  if (n) state.view = n.done_at ? 'done' : isLater(n) ? 'later' : 'now';
  if (n && !forMe(n)) state.showElsewhere = true;
  state.flash = id;
  render(true);
}

addEventListener('dragover', (e) => { if (cfg.device && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length || !cfg.device) return;
  e.preventDefault();
  const open = $('.sheet textarea');
  if (!open) compose(files); else toast('Close the open note first');
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('focus', () => sync());
addEventListener('online', () => sync());

if (!D && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.open) { sync().then(() => openNote(e.data.open)); } });
}
if (D) {
  D.on('compose', () => { if (cfg.device && !$('.sheet')) compose(); });
  D.on('open-note', (id) => openNote(id));
}

render(true);
if (cfg.device) {
  sync().then(() => {
    const m = location.hash.match(/n=(\w+)/);
    if (m) { openNote(m[1]); history.replaceState(null, '', location.pathname); }
    enablePush(false);
  });
}
setInterval(() => { if (D || !document.hidden) sync(); }, 5000);
})();
