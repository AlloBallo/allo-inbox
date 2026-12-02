const { contextBridge, ipcRenderer } = require('electron');

const seed = ipcRenderer.sendSync('seed');

contextBridge.exposeInMainWorld('desktop', {
  base: seed.base,
  seed: { key: seed.key },
  version: seed.version,
  setBase: (url) => ipcRenderer.sendSync('set-base', url),
  prefs: () => ipcRenderer.sendSync('prefs'),
  setPref: (k, v) => ipcRenderer.send('set-pref', k, v),
  hide: () => ipcRenderer.send('hide'),
  setCount: (n) => ipcRenderer.send('count', n),
  notify: (o) => ipcRenderer.send('notify', o),
  on: (ch, fn) => { if (['compose', 'open-note'].includes(ch)) ipcRenderer.on(ch, (_e, a) => fn(a)); },
});
