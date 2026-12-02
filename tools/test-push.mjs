// Checks our Web Push encryption against the reference http_ece library, and the time parser.
import crypto from 'node:crypto';
import ece from 'http_ece';
import { encryptPayload } from '../server/src/push.js';
import { parseWhen } from '../server/src/time.js';

const ua = crypto.createECDH('prime256v1');
ua.generateKeys();
const auth = crypto.randomBytes(16);
const msg = JSON.stringify({ id: 'abc', title: 'From PC', body: 'Héllo \u{1F44B} αλλο' });

const body = Buffer.from(await encryptPayload(ua.getPublicKey().toString('base64url'), auth.toString('base64url'), new TextEncoder().encode(msg)));
const out = ece.decrypt(body, { version: 'aes128gcm', privateKey: ua, authSecret: auth.toString('base64url') }).toString();
console.log(out === msg ? 'PUSH ENCRYPTION OK' : 'PUSH MISMATCH: ' + out);

const fmt = (ms) => ms && new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam' });
const now = Date.UTC(2026, 11, 1, 21, 30); // 22:30 Amsterdam
for (const w of ['', '2h', 'in 30 min', 'tonight', 'tomorrow', '8:15', '2026-12-05T10:00:00+01:00']) console.log(JSON.stringify(w).padEnd(30), fmt(parseWhen(w, now)));
