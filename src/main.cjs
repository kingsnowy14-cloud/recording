const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, screen, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
let win, tray, isQuitting = false;
let hotkeys = { toggle: 'F8', replay: 'F9', show: 'F10' };
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function saveHotkeys() { try { fs.writeFileSync(path.join(app.getPath('userData'), 'hotkeys.json'), JSON.stringify(hotkeys, null, 2)); } catch (e) { console.error('Could not save hotkeys', e); } }
function registerHotkeys(next = hotkeys) {
  globalShortcut.unregisterAll(); hotkeys = { ...hotkeys, ...next };
  const bind = (key, channel) => { if (!key) return; try { if (!globalShortcut.register(key, () => { if (channel === 'hotkey-show' && win) { win.show(); win.focus(); } else send(channel); })) send('hotkey-error', { key, message: 'Diese Taste ist bereits belegt.' }); } catch (e) { send('hotkey-error', { key, message: e.message }); } };
  bind(hotkeys.toggle, 'hotkey-toggle'); bind(hotkeys.replay, 'hotkey-replay'); bind(hotkeys.show, 'hotkey-show');
}
function createWindow() {
  win = new BrowserWindow({ width:1120,height:760,minWidth:850,minHeight:620,backgroundColor:'#0b1018',show:false,title:'REC Studio',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false} });
  win.loadFile(path.join(__dirname,'index.html')); win.once('ready-to-show',()=>win.show());
  win.on('close',event=>{if(!isQuitting){event.preventDefault();win.hide()}});
}
function createTray() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#df4053"/><path d="M22.5 9H14a6 6 0 0 0 0 12h8.5v-4H14a2 2 0 0 1 0-4h8.5z" fill="#fff"/></svg>';
  tray = new Tray(nativeImage.createFromDataURL('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)));
  tray.setToolTip('REC Studio');
  tray.setContextMenu(Menu.buildFromTemplate([{label:'REC Studio öffnen',click:()=>{win.show();win.focus()}},{label:'Aufnahme starten / stoppen (F8)',click:()=>send('hotkey-toggle')},{label:'Replay-Clip speichern (F9)',click:()=>send('hotkey-replay')},{type:'separator'},{label:'Beenden',click:()=>{isQuitting=true;app.quit()}}]));
  tray.on('double-click',()=>{win.show();win.focus()});
}
app.whenReady().then(()=>{
  try { const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'hotkeys.json'),'utf8')); hotkeys = { ...hotkeys, ...saved }; } catch {}
  createWindow(); createTray(); registerHotkeys();
  app.on('activate',()=>{if(!win)createWindow();else win.show()});
});
app.on('before-quit',()=>{isQuitting=true;globalShortcut.unregisterAll()}); app.on('will-quit',()=>globalShortcut.unregisterAll());
ipcMain.handle('capture:sources',async()=>{const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:320,height:180},fetchWindowIcons:true});return sources.map(s=>({id:s.id,name:s.name,type:s.id.startsWith('screen:')?'screen':'window',thumbnail:s.thumbnail.toDataURL()}))});
ipcMain.handle('capture:source',async(_event,id)=>{const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1,height:1}});const source=sources.find(s=>s.id===id);if(!source)throw new Error('Aufnahmequelle nicht gefunden.');return{id:source.id,name:source.name,display:screen.getPrimaryDisplay().size}});
ipcMain.handle('hotkeys:set',(_event,keys)=>{registerHotkeys(keys);saveHotkeys();return hotkeys});
ipcMain.handle('app:minimize',()=>win&&win.minimize()); ipcMain.handle('app:hide',()=>win&&win.hide()); ipcMain.handle('app:show',()=>{if(win){win.show();win.focus()}});
ipcMain.handle('app:quit',()=>{isQuitting=true;app.quit()});
