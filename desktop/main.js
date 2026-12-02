// αλλο inbox for Windows: a pinned notes panel + tray icon + toasts.
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, globalShortcut, screen, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const APP_ID = 'app.alloresearch.inbox';
const asset = (f) => path.join(__dirname, 'assets', f);

app.setAppUserModelId(APP_ID);
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const userFile = (f) => path.join(app.getPath('userData'), f);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(userFile(f), 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(userFile(f), JSON.stringify(v, null, 1)); } catch {} };

let prefs = { top: false, popup: true, autostart: true, ...readJson('prefs.json', {}) };
// seed.json (optional, in %APPDATA%\allo-inbox) can pre-fill { "base": "https://your-server", "key": "..." }.
// Otherwise the first-run screen asks for the server address and a pairing code.
const seed = readJson('seed.json', {});
const cleanBase = (u) => String(u || '').trim().replace(/\/+$/, '');
let BASE = cleanBase(seed.base || prefs.base);
let win = null;
let tray = null;
let quitting = false;
let count = 0;
const toasts = new Set();

function savePrefs() { writeJson('prefs.json', prefs); }

function applyAutostart() {
  if (!app.isPackaged) return; // only the installed app registers itself
  app.setLoginItemSettings({ openAtLogin: !!prefs.autostart, args: ['--startup'] });
}

function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 400;
  const height = Math.min(780, wa.height - 40);
  return { width, height, x: wa.x + wa.width - width - 20, y: wa.y + 20 };
}

function onScreen(b) {
  return b && screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width - 60 && b.x + b.width > a.x + 60 && b.y >= a.y - 10 && b.y < a.y + a.height - 60;
  });
}

function createWindow(showMode) {
  const b = onScreen(prefs.bounds) ? prefs.bounds : defaultBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 340,
    minHeight: 420,
    frame: false,
    show: false,
    title: 'αλλο inbox',
    icon: asset('icon.ico'),
    backgroundColor: '#0d0f12',
    alwaysOnTop: !!prefs.top,
    // backgroundThrottling off: otherwise Windows slows a hidden window's timers to once a minute and reminders run late
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, spellcheck: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { if (showMode === 'inactive') win.showInactive(); else if (showMode !== 'hidden') win.show(); });

  const remember = () => { if (!win.isMinimized() && !win.isMaximized()) { prefs.bounds = win.getBounds(); savePrefs(); } };
  win.on('focus', () => win.flashFrame(false));
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });

  // links open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
}

function showWindow(focus = true) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (focus) { win.show(); win.focus(); } else if (!win.isVisible()) win.showInactive();
}

function buildTray() {
  const img = nativeImage.createFromPath(asset('tray.png'));
  img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(asset('tray@2x.png')) });
  tray = new Tray(img);
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(count ? `αλλο inbox · ${count} open` : 'αλλο inbox');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open αλλο inbox', click: () => showWindow() },
    { label: 'New note', accelerator: 'Ctrl+Alt+N', click: () => { showWindow(); win.webContents.send('compose'); } },
    { type: 'separator' },
    { label: 'Keep on top', type: 'checkbox', checked: !!prefs.top, click: (i) => setPref('top', i.checked) },
    { label: 'Pop up when a note arrives', type: 'checkbox', checked: !!prefs.popup, click: (i) => setPref('popup', i.checked) },
    { label: 'Start with Windows', type: 'checkbox', checked: !!prefs.autostart, click: (i) => setPref('autostart', i.checked) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

function setPref(k, v) {
  prefs[k] = v;
  savePrefs();
  if (k === 'top' && win) win.setAlwaysOnTop(!!v);
  if (k === 'autostart') applyAutostart();
  refreshTray();
}

// ---- bridge for the UI
ipcMain.on('seed', (e) => { e.returnValue = { key: seed.key || null, base: BASE || null, version: app.getVersion() }; });
ipcMain.on('set-base', (e, url) => {
  const u = cleanBase(url);
  if (/^https:\/\/[^\s/]+$/i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u)) { BASE = u; prefs.base = u; savePrefs(); e.returnValue = u; }
  else e.returnValue = null;
});
ipcMain.on('prefs', (e) => { e.returnValue = { top: !!prefs.top, popup: !!prefs.popup, autostart: !!prefs.autostart }; });
ipcMain.on('set-pref', (_e, k, v) => { if (['top', 'popup', 'autostart'].includes(k)) setPref(k, !!v); });
ipcMain.on('hide', () => win && win.hide());
ipcMain.on('count', (_e, n) => { if (n !== count) { count = n; refreshTray(); } });
ipcMain.on('notify', (_e, { id, title, body, popup }) => {
  if (prefs.popup && popup !== false) popUp(id); // popup:false = just the Windows notification

  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(title || 'αλλο inbox'), body: String(body || ''), icon: asset('icon.png') });
  toasts.add(n);
  n.on('click', () => { showWindow(); win.webContents.send('open-note', id); toasts.delete(n); });
  n.on('close', () => toasts.delete(n));
  n.show();
});

// ---- pop the panel to the front of the screen (without taking the keyboard away from what you're typing in)
let pendingPop = null;
let popTimer = null;

// Windows reports when a fullscreen game or a presentation is running; popping a window over that would minimise the game.
const FG_PS = `Add-Type -Namespace W -Name U -MemberDefinition @'
[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
'@
$s = 0; [void][W.U]::SHQueryUserNotificationState([ref]$s)
$h = [W.U]::GetForegroundWindow(); $sb = New-Object System.Text.StringBuilder 256; [void][W.U]::GetClassName($h, $sb, 256)
$p = 0; [void][W.U]::GetWindowThreadProcessId($h, [ref]$p)
"$s|$($sb.ToString())|$p"`;

function fullscreenBusy() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', FG_PS], { windowsHide: true, timeout: 10000 }, (err, out) => {
      if (err) return resolve(false);
      const state = parseInt(String(out).trim().split('|')[0], 10);
      // Only hold back for true (exclusive) fullscreen games and presentation mode: popping over those can minimise them.
      // State 2 ("busy") also fires for any big borderless window (even the Claude app), so it doesn't count;
      // the panel shows there without taking keyboard focus.
      resolve(state === 3 || state === 4);
    });
  });
}

async function popUp(id) {
  if (!win) return;
  pendingPop = id;
  clearTimeout(popTimer);
  if (await fullscreenBusy()) { popTimer = setTimeout(() => popUp(pendingPop), 20000); return; } // try again when you're out of the game
  pendingPop = null;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  setTimeout(() => { if (win) win.setAlwaysOnTop(!!prefs.top); }, 600);
  win.flashFrame(true);
  win.webContents.send('open-note', id);
}

app.on('second-instance', () => showWindow());
app.whenReady().then(() => {
  const startup = process.argv.includes('--startup');
  createWindow(startup ? 'inactive' : 'show');
  buildTray();
  applyAutostart();
  globalShortcut.register('Control+Alt+N', () => { showWindow(); win.webContents.send('compose'); });
});
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());
