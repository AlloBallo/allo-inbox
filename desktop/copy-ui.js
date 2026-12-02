// Copies the shared web UI (server/public) into ui/ so the Windows app runs the same screens offline.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'server', 'public');
const dst = path.join(__dirname, 'ui');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true, filter: (p) => !p.endsWith('sw.js') && !p.endsWith('.webmanifest') });
console.log('ui copied');
