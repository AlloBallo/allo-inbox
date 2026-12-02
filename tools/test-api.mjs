// End-to-end check of the live API. Creates test data and removes it again.
import fs from 'node:fs';
const { APP_KEY } = JSON.parse(fs.readFileSync(new URL('./secrets.json', import.meta.url)));
const BASE = process.env.ALLO_BASE; // e.g. https://allo-inbox.yourname.workers.dev
if (!BASE) { console.error('Set ALLO_BASE to your server address first.'); process.exit(1); }
let dev = null;
const api = async (path, opts = {}) => {
  const headers = { Authorization: 'Bearer ' + APP_KEY, ...(dev ? { 'X-Device': dev } : {}), ...(opts.headers || {}) };
  let body = opts.body;
  if (body && typeof body === 'object' && !(body instanceof Blob) && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const r = await fetch(BASE + path, { method: opts.method || 'GET', headers, body });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer();
  if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(j));
  return j;
};
const ok = (cond, msg) => console.log((cond ? 'PASS ' : 'FAIL ') + msg);

const noauth = await fetch(BASE + '/api/sync');
ok(noauth.status === 401, 'rejects requests without the key');
const home = await fetch(BASE + '/');
ok(home.ok && (await home.text()).includes('app.js'), 'serves the web app');

const pc = (await api('/api/devices', { method: 'POST', body: { name: 'TestPC', kind: 'pc' } })).device;
const ph = (await api('/api/devices', { method: 'POST', body: { name: 'TestPhone', kind: 'phone' } })).device;
dev = pc.id;
ok(pc.id && ph.id, 'registers devices');

const file = await api('/api/files', { method: 'POST', body: new Blob([fs.readFileSync(new URL('../server/public/icons/icon-192.png', import.meta.url))], { type: 'image/png' }), headers: { 'Content-Type': 'image/png', 'X-Filename': 'icon.png' } });
ok(file.key && file.size > 1000, 'uploads a photo');
const back = await api('/api/files/' + file.key);
ok(back.byteLength === file.size, 'downloads the photo again');

const n1 = (await api('/api/notes', { method: 'POST', body: { text: 'check this https://github.com/cloudflare/workers-sdk', targets: [ph.id], attachments: [file] } })).note;
ok(n1.targets[0] === ph.id, 'creates a note for the phone only');
const n2 = (await api('/api/notes', { method: 'POST', body: { text: 'later one', remind_at: Date.now() + 3600e3 } })).note;
ok(n2.remind_at > Date.now(), 'creates a reminder for later');

const q = await fetch(BASE + '/api/quick', { method: 'POST', headers: { Authorization: 'Bearer ' + APP_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'from shortcut', to: 'TestPC', when: '2h' }) }).then((r) => r.json());
ok(q.ok && /TestPC/.test(q.message), 'Shortcut endpoint: ' + q.message);

await new Promise((r) => setTimeout(r, 4000));
const s = await api('/api/sync?since=0');
const got1 = s.notes.find((n) => n.id === n1.id);
ok(got1 && got1.link && got1.link.title, 'link preview: ' + (got1?.link?.title || 'none'));
ok(s.devices.length >= 2, 'sync returns devices');

const p = await api('/api/notes/' + n1.id, { method: 'PATCH', body: { done: true } });
ok(p.note.done_at, 'marks a note done');
const sn = await api('/api/notes/' + n1.id, { method: 'PATCH', body: { remind_at: Date.now() + 7200e3 } });
ok(!sn.note.done_at && sn.note.remind_at, 'snoozes a note');

const code = (await api('/api/pair/start', { method: 'POST' })).code;
const bad = await fetch(BASE + '/api/pair/claim', { method: 'POST', body: JSON.stringify({ code: '000000' === code ? '111111' : '000000' }), headers: { 'Content-Type': 'application/json' } });
ok(bad.status === 403, 'rejects a wrong pairing code');
const good = await fetch(BASE + '/api/pair/claim', { method: 'POST', body: JSON.stringify({ code }), headers: { 'Content-Type': 'application/json' } }).then((r) => r.json());
ok(good.key === APP_KEY, 'pairs with the right code');

// clean up
for (const n of s.notes) if ([n1.id, n2.id, q.id].includes(n.id)) await api('/api/notes/' + n.id, { method: 'DELETE' });
await api('/api/devices/' + pc.id, { method: 'DELETE' });
await api('/api/devices/' + ph.id, { method: 'DELETE' });
const after = await api('/api/sync?since=0');
ok(!after.notes.some((n) => [n1.id, n2.id, q.id].includes(n.id)) && !after.devices.some((d) => [pc.id, ph.id].includes(d.id)), 'cleaned up test data');
