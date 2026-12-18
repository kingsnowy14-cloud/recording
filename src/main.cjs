const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, screen } = require('electron');
const path = require('node:path');

let win;
let tray;
let isQuitting = false;
let hotkeys = { toggle: 'F8', replay: 'F9', show: 'F10' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
function registerHotkeys(next = hotkeys) {
  globalShortcut.unregisterAll();
  hotkeys = { ...hotkeys, ...next };
  const bind = (key, channel) => {
    if (!key) return;
    try {
      if (!globalShortcut.register(key, () => send(channel))) {
        send('hotkey-error', { key, message: 'Diese Taste ist bereits belegt.' });
      }
    } catch (e) { send('hotkey-error', { key, message: e.message }); }
  };
  bind(hotkeys.toggle, 'hotkey-toggle');
  bind(hotkeys.replay, 'hotkey-replay');
  bind(hotkeys.show, 'hotkey-show');
}
function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 850, minHeight: 620,
    backgroundColor: '#0b1018', show: false,
    title: 'REC Studio',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', (event) => {
    if (!isQuitting) { event.preventDefault(); win.hide(); }
  });
}
function createTray() {
  // A tiny generated PNG keeps the app self-contained and avoids external icon assets.
  const { nativeImage } = require('electron');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAKUlEQVQ4T2NkYGD4z0ABYBw1gGE0DBgYGBg+M8A0GJgYGBgYGBgYGBgAAAwAAgQFj8n8AAAAASUVORK5CYII=', 'base64');
  tray = new Tray(nativeImage.createFromBuffer(png));
  tray.setToolTip('REC Studio');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'REC Studio öffnen', click: () => { win.show(); win.focus(); } },
    { label: 'Aufnahme starten / stoppen (F8)', click: () => send('hotkey-toggle') },
    { label: 'Replay-Clip speichern (F9)', click: () => send('hotkey-replay') },
    { type: 'separator' },
    { label: 'Beenden', click: () => { isQuitting = true; app.quit(); } }
  ]));
  tray.on('double-click', () => { win.show(); win.focus(); });
}
app.whenReady().then(() => {
  createWindow();
  createTray();
  registerHotkeys();
  app.on('activate', () => { if (!win) createWindow(); else win.show(); });
});
app.on('before-quit', () => { isQuitting = true; globalShortcut.unregisterAll(); });
app.on('will-quit', () => globalShortcut.unregisterAll());

ipcMain.handle('capture:sources', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
  return sources.map(s => ({ id: s.id, name: s.name, type: s.id.startsWith('screen:') ? 'screen' : 'window', thumbnail: s.thumbnail.toDataURL() }));
});
ipcMain.handle('capture:source', async (_event, id) => {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1, height: 1 } });
  const source = sources.find(s => s.id === id);
  if (!source) throw new Error('Aufnahmequelle nicht gefunden.');
  return { id: source.id, name: source.name, display: screen.getPrimaryDisplay().size };
});
ipcMain.handle('hotkeys:set', (_event, keys) => { registerHotkeys(keys); return hotkeys; });
ipcMain.handle('app:minimize', () => win && win.minimize());
ipcMain.handle('app:hide', () => win && win.hide());
ipcMain.handle('app:quit', () => { isQuitting = true; app.quit(); });
