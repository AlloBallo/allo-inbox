// Creates the secret keys for your own αλλο inbox server.
//   node tools/gen-secrets.mjs
// Writes tools/secrets.json (never commit it) and tools/worker-secrets.json (for `wrangler secret bulk`, delete after use).
import crypto from 'node:crypto';
import fs from 'node:fs';

const here = new URL('.', import.meta.url);
const out = new URL('secrets.json', here);
if (fs.existsSync(out)) {
  console.error('tools/secrets.json already exists. Delete it first if you really want new keys (old devices will need to pair again).');
  process.exit(1);
}

const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = privateKey.export({ format: 'jwk' });
const VAPID_PUBLIC = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const APP_KEY = crypto.randomBytes(24).toString('base64url');
const VAPID_PRIVATE = JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d });

fs.writeFileSync(out, JSON.stringify({ APP_KEY, VAPID_PRIVATE, VAPID_PUBLIC }, null, 1));
fs.writeFileSync(new URL('worker-secrets.json', here), JSON.stringify({ APP_KEY, VAPID_PRIVATE }));

console.log('Wrote tools/secrets.json and tools/worker-secrets.json\n');
console.log('Put this in server/wrangler.jsonc as VAPID_PUBLIC:\n  ' + VAPID_PUBLIC + '\n');
console.log('Then upload the secrets:  cd server && wrangler secret bulk ../tools/worker-secrets.json');
console.log('and delete tools/worker-secrets.json afterwards.');
