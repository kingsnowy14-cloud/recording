const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, screen, nativeImage, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
let win, tray, overlayWin, isQuitting = false;
let appBehavior = { hotkeysWhenHidden: true, desktopOverlay: true, closeToTray: true };
function overlayUpdate(data = {}) { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:update', data); }
const gotSingleInstanceLock = app.requestSingleInstanceLock();
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
function updateStatus(status, data = {}) { send('update:status', { status, ...data }); }
autoUpdater.on('checking-for-update', () => updateStatus('checking'));
autoUpdater.on('update-available', info => updateStatus('available', { version: info.version }));
autoUpdater.on('update-not-available', info => updateStatus('latest', { version: info.version }));
autoUpdater.on('download-progress', p => updateStatus('progress', { percent: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', info => updateStatus('downloaded', { version: info.version }));
autoUpdater.on('error', e => updateStatus('error', { message: e.message }));
let hotkeys = { toggle: 'F8', replay: 'F9', show: 'F10', screenshot: 'F12' };
function send(channel, payload) { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload); }
function libraryDir(kind) {
  const base = kind === 'screenshots' ? app.getPath('pictures') : app.getPath('videos');
  const dir = path.join(base, 'KingSnowy Recording', kind === 'screenshots' ? 'Screenshots' : 'Clips');
  fs.mkdirSync(dir, { recursive: true }); return dir;
}
function saveHotkeys() { try { fs.writeFileSync(path.join(app.getPath('userData'), 'hotkeys.json'), JSON.stringify(hotkeys, null, 2)); } catch (e) { console.error(e); } }
function registerHotkeys(next = hotkeys) {
  globalShortcut.unregisterAll();
  hotkeys = { ...hotkeys, ...next };
  const entries = [[hotkeys.toggle, 'hotkey-toggle'], [hotkeys.replay, 'hotkey-replay'], [hotkeys.show, 'hotkey-show'], [hotkeys.screenshot, 'hotkey-screenshot']];
  const seen = new Set();
  for (const [key, channel] of entries) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    try {
      const registered = globalShortcut.register(key, () => {
        if (!appBehavior.hotkeysWhenHidden && (!win || win.isDestroyed() || !win.isVisible())) return;
        if (channel === 'hotkey-show') { if (win && !win.isDestroyed()) { win.show(); win.focus(); } return; }
        send(channel);
      });
      if (!registered) send('hotkey-error', { key, message: 'Diese Taste ist bereits belegt oder doppelt vergeben.' });
    } catch (e) { send('hotkey-error', { key, message: e.message }); }
  }
}
function createOverlayWindow() {
  overlayWin = new BrowserWindow({ width: 340, height: 92, x: 24, y: 24, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
}
function createWindow() {
  win = new BrowserWindow({width:1180,height:820,minWidth:760,minHeight:560,backgroundColor:'#050b18',icon:path.join(__dirname,'../build/ksr-icon.png'),show:false,frame:false,autoHideMenuBar:true,alwaysOnTop:false,skipTaskbar:false,title:'KingSnowy Recording',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false}});
  win.loadFile(path.join(__dirname,'index.html'));
  win.on('close', event => { if (!isQuitting && appBehavior.closeToTray) { event.preventDefault(); win.hide(); } });
  win.once('ready-to-show',()=>{win.show();win.focus();});
  win.once('ready-to-show',()=>registerHotkeys());
  win.on('maximize',()=>send('window:maximized',true));win.on('unmaximize',()=>send('window:maximized',false));
}
function createTray() {
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="#df4053"/><circle cx="16" cy="16" r="7" fill="#fff"/></svg>';
  const iconPath=path.join(__dirname,'../build/ksr-icon.png');
  const bucketIcon=nativeImage.createFromPath(iconPath);
  tray=new Tray(bucketIcon.isEmpty()?nativeImage.createFromDataURL('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)):bucketIcon);
  tray.setToolTip('KingSnowy Recording · Ein Klick öffnet REC Studio'); tray.setContextMenu(Menu.buildFromTemplate([{label:'REC Studio öffnen',click:()=>{win.show();win.focus();}},{label:'Aufnahme starten / stoppen (F8)',click:()=>send('hotkey-toggle')},{label:'Replay-Clip speichern (F9)',click:()=>send('hotkey-replay')},{type:'separator'},{label:'Beenden',click:()=>{isQuitting=true;app.quit();}}]));
  tray.on('click',()=>{win?.show();win?.focus();});
}
if(gotSingleInstanceLock){app.on('second-instance',()=>{if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();});app.whenReady().then(()=>{try{hotkeys={...hotkeys,...JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'hotkeys.json'),'utf8'))};}catch{} try{appBehavior={...appBehavior,...JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'behavior.json'),'utf8'))};}catch{} createWindow();createOverlayWindow();createTray();if(app.isPackaged){setTimeout(()=>autoUpdater.checkForUpdates().catch(e=>updateStatus('error',{message:e.message})),3000);}app.on('activate',()=>{win?.show();win?.focus();});});}else{app.quit();}
app.on('before-quit',()=>{isQuitting=true;globalShortcut.unregisterAll();});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:behavior', (_e, next = {}) => { appBehavior = { ...appBehavior, ...next }; try { fs.writeFileSync(path.join(app.getPath('userData'), 'behavior.json'), JSON.stringify(appBehavior, null, 2)); } catch {} registerHotkeys(); if (!appBehavior.desktopOverlay) { overlayWin?.hide(); } return appBehavior; });
ipcMain.on('overlay:update', (_e, data = {}) => { if (!appBehavior.desktopOverlay) return; overlayUpdate(data); if (data.visible) overlayWin?.showInactive(); else if (!data.recording && !data.message) overlayWin?.hide(); });
ipcMain.handle('background:load', async () => {
  try {
    const response = await fetch('https://rec-studio-media-api-production.up.railway.app/api/icon?v=1.0.9', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const type = response.headers.get('content-type') || 'image/png';
    if (!type.startsWith('image/')) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 15 * 1024 * 1024) return null;
    return 'data:' + type + ';base64,' + bytes.toString('base64');
  } catch (error) {
    console.warn('KingSnowy Recording app icon unavailable:', error.message);
    return null;
  }
});
ipcMain.handle('capture:sources',async()=>{const ss=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:320,height:180},fetchWindowIcons:true});return ss.map(s=>({id:s.id,name:s.name,type:s.id.startsWith('screen:')?'screen':'window'}));});
ipcMain.handle('capture:source',async(_e,id)=>{const ss=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1,height:1}});const s=ss.find(x=>x.id===id);if(!s)throw Error('Aufnahmequelle nicht gefunden.');return{id:s.id,name:s.name,display:screen.getPrimaryDisplay().size};});
ipcMain.handle('hotkeys:set',(_e,k)=>{const values=[k?.toggle,k?.replay,k?.show,k?.screenshot].filter(Boolean);if(new Set(values).size!==values.length)throw Error('Bitte für jede Funktion eine andere Taste festlegen.');registerHotkeys(k);saveHotkeys();return hotkeys;});
ipcMain.handle('library:list',()=>['clips','screenshots'].flatMap(kind=>fs.readdirSync(libraryDir(kind),{withFileTypes:true}).filter(x=>x.isFile()).map(x=>{const p=path.join(libraryDir(kind),x.name),st=fs.statSync(p);return{name:x.name,path:p,kind,size:st.size,modified:st.mtimeMs};})).sort((a,b)=>b.modified-a.modified));
ipcMain.handle('library:save',(_e,{kind,name,bytes})=>{if(!['clips','screenshots'].includes(kind))throw Error('Ungültiger Medientyp.');const safe=path.basename(String(name||'Aufnahme.bin')).replace(/[<>:"/\\|?*\x00-\x1F]/g,'_');const dir=libraryDir(kind);let target=path.join(dir,safe);if(fs.existsSync(target)){const ext=path.extname(safe),stem=path.basename(safe,ext);target=path.join(dir,stem+'-'+Date.now()+ext);}fs.writeFileSync(target,Buffer.from(bytes));return{name:path.basename(target),path:target,kind,size:fs.statSync(target).size,modified:Date.now()};});
ipcMain.handle('library:open',(_e,p)=>shell.openPath(p));
ipcMain.handle('library:reveal',(_e,p)=>shell.showItemInFolder(p));
ipcMain.handle('library:delete',(_e,p)=>{const roots=['clips','screenshots'].map(k=>libraryDir(k));const resolved=path.resolve(p);if(!roots.some(d=>resolved.startsWith(d+path.sep)))throw Error('Ungültiger Speicherpfad.');if(fs.existsSync(resolved))fs.unlinkSync(resolved);return true;});
ipcMain.handle('library:folder',(_e,kind)=>shell.openPath(libraryDir(kind)));
ipcMain.handle('app:minimize',()=>win?.minimize());ipcMain.handle('app:maximize-toggle',()=>{if(win?.isMaximized())win.unmaximize();else win?.maximize();});ipcMain.handle('app:hide',()=>{if(appBehavior.closeToTray)win?.hide();else{isQuitting=true;app.quit();}});ipcMain.handle('app:show',()=>{win?.show();win?.focus();});ipcMain.handle('app:quit',()=>{isQuitting=true;app.quit();});

ipcMain.handle('update:check',async()=>{if(!app.isPackaged){updateStatus('dev');return{status:'dev'};}try{await autoUpdater.checkForUpdates();return{status:'checking'};}catch(e){updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:download',async()=>{try{await autoUpdater.downloadUpdate();return{status:'downloading'};}catch(e){updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:install',()=>autoUpdater.quitAndInstall());
