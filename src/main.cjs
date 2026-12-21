const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, screen, nativeImage, shell, dialog } = require('electron');
// Work around intermittent Chromium GPU/compositor blank-window failures on some Windows drivers.
app.disableHardwareAcceleration();
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
let win, tray, overlayWin, isQuitting = false, appLanguage = 'en', rendererReady = false;
let rendererCrashRecoveryCount = 0;
function writeStartupLog(label, details = '') {
  try {
    const file = path.join(app.getPath('userData'), 'startup.log');
    const line = '[' + new Date().toISOString() + '] ' + label + (details ? ' ' + String(details) : '') + '\n';
    fs.appendFileSync(file, line, 'utf8');
  } catch (error) { console.error('Could not write startup log:', error); }
}
process.on('uncaughtException', error => writeStartupLog('MAIN_UNCAUGHT_EXCEPTION', error?.stack || error?.message || error));
process.on('unhandledRejection', reason => writeStartupLog('MAIN_UNHANDLED_REJECTION', reason?.stack || reason?.message || reason));
const pendingHotkeyActions = [];
let appBehavior = { hotkeysWhenHidden: true, desktopOverlay: true, closeToTray: true };
function overlayUpdate(data = {}) { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:update', { ...data, language: appLanguage }); }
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
let hotkeyBehavior = { toggle: 'single', replay: 'single', show: 'single', screenshot: 'single' };
let hotkeyPressWindow = 450;
const hotkeyPressState = new Map();
function send(channel, payload) {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  if (channel.startsWith('hotkey-') && !rendererReady) { pendingHotkeyActions.push([channel, payload]); return; }
  if (rendererReady) win.webContents.send(channel, payload);
}
function libraryDir(kind) {
  const base = kind === 'screenshots' ? app.getPath('pictures') : app.getPath('videos');
  const dir = path.join(base, 'KingSnowy Recording', kind === 'screenshots' ? 'Screenshots' : 'Clips');
  fs.mkdirSync(dir, { recursive: true }); return dir;
}
function saveHotkeys() { try { fs.writeFileSync(path.join(app.getPath('userData'), 'hotkeys.json'), JSON.stringify(hotkeys, null, 2)); } catch (e) { console.error(e); } }
function fireHotkey(channel) {
  if (channel === 'hotkey-show') { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } return; }
  if (!appBehavior.hotkeysWhenHidden && (!win || win.isDestroyed() || !win.isVisible())) return;
  send(channel);
}
function registerHotkeys(next = hotkeys) {
  globalShortcut.unregisterAll();
  hotkeyPressState.forEach(state => { if (state.timer) clearTimeout(state.timer); });
  hotkeyPressState.clear();
  hotkeys = { ...hotkeys, ...next };
  const normalizeAccelerator = value => {
    const aliases = { CONTROL: 'Ctrl', CTRL: 'Ctrl', COMMAND: 'Super', WINDOWS: 'Super', CMD: 'Super', ESCAPE: 'Esc', RETURN: 'Enter', ARROWUP: 'Up', ARROWDOWN: 'Down', ARROWLEFT: 'Left', ARROWRIGHT: 'Right', PAGEUP: 'PageUp', PAGEDOWN: 'PageDown' };
    const parts = String(value || '').trim().split('+').map(part => part.trim()).filter(Boolean);
    if (!parts.length) return '';
    const modifiers = [];
    let key = parts.pop();
    for (const part of parts) {
      const canonical = aliases[part.toUpperCase()] || part;
      if (['Ctrl','Alt','Shift','Super'].includes(canonical) && !modifiers.includes(canonical)) modifiers.push(canonical);
    }
    const canonicalKey = aliases[key.toUpperCase()] || (key.length === 1 ? key.toUpperCase() : key);
    return [...modifiers, canonicalKey].join('+');
  };
  const entries = [[hotkeys.toggle, 'hotkey-toggle', 'toggle'], [hotkeys.replay, 'hotkey-replay', 'replay'], [hotkeys.show, 'hotkey-show', 'show'], [hotkeys.screenshot, 'hotkey-screenshot', 'screenshot']];
  const seen = new Set();
  const failures = [];
  for (const [rawKey, channel, action] of entries) {
    const key = normalizeAccelerator(rawKey);
    if (!key) continue;
    if (seen.has(key)) { failures.push(key); continue; }
    seen.add(key);
    try {
      const registered = globalShortcut.register(key, () => {
        const mode = hotkeyBehavior[action] || 'single';
        if (mode === 'single') { fireHotkey(channel); return; }
        const state = hotkeyPressState.get(action) || { count: 0, timer: null };
        state.count += 1;
        if (state.timer) clearTimeout(state.timer);
        const required = mode === 'triple' ? 3 : 2;
        if (state.count >= required) {
          clearTimeout(state.timer); hotkeyPressState.delete(action); fireHotkey(channel); return;
        }
        state.timer = setTimeout(() => {
          hotkeyPressState.delete(action);
        }, Math.max(200, Math.min(1500, Number(hotkeyPressWindow) || 450)));
        hotkeyPressState.set(action, state);
      });
      if (!registered) { failures.push(key); send('hotkey-error', { key, message: appLanguage==='en'?'This key is already in use by another app. Choose a different shortcut.':'Diese Taste wird bereits von einer anderen App verwendet. Bitte wähle eine andere Tastenkombination.' }); }
    } catch (e) { failures.push(key); send('hotkey-error', { key, message: e.message }); }
  }
  return failures;
}
function positionOverlayWindow() { if (!overlayWin || overlayWin.isDestroyed()) return; const area = screen.getPrimaryDisplay().workArea; overlayWin.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height }); }
function createOverlayWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  overlayWin = new BrowserWindow({ width: area.width, height: area.height, x: area.x, y: area.y, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } });
  screen.on('display-metrics-changed', positionOverlayWindow);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
}
function createWindow() {
  win = new BrowserWindow({width:1440,height:960,minWidth:900,minHeight:680,backgroundColor:'#050b18',icon:path.join(__dirname,'../build/ksr-icon.png'),show:false,frame:false,autoHideMenuBar:true,alwaysOnTop:false,skipTaskbar:false,title:'KingSnowy Recording',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false}});
  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    while (pendingHotkeyActions.length) { const [channel, payload] = pendingHotkeyActions.shift(); send(channel, payload); }
    registerHotkeys();
  });
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) writeStartupLog('RENDERER_CONSOLE', JSON.stringify({ level, message, line, sourceId }));
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    writeStartupLog('DID_FAIL_LOAD', JSON.stringify({ errorCode, errorDescription, validatedURL, isMainFrame }));
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    rendererReady = false;
    writeStartupLog('RENDER_PROCESS_GONE', JSON.stringify(details));
    if (!isQuitting && rendererCrashRecoveryCount < 1 && win && !win.isDestroyed()) {
      rendererCrashRecoveryCount += 1;
      setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache(); }, 1200);
    }
  });
  win.loadFile(path.join(__dirname,'index.html')).catch(error => writeStartupLog('LOAD_FILE_FAILED', error?.stack || error?.message || error));
  win.on('close', event => { if (isQuitting) return; if (appBehavior.closeToTray) { event.preventDefault(); win.hide(); } else { isQuitting = true; app.quit(); } });
  win.once('ready-to-show',()=>{win.maximize();win.show();win.focus();});
  win.once('ready-to-show',()=>registerHotkeys());
  win.on('maximize',()=>send('window:maximized',true));win.on('unmaximize',()=>send('window:maximized',false));
}
function updateTrayMenu() {
  if (!tray) return;
  const en = appLanguage === 'en';
  tray.setToolTip(en ? 'KingSnowy Recording · Click to open KingSnowy Recording' : 'KingSnowy Recording · Ein Klick öffnet KingSnowy Recording');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:en?'Open KingSnowy Recording':'KingSnowy Recording öffnen',click:()=>{win?.show();win?.focus();}},
    {label:en?'Start / stop recording (F8)':'Aufnahme starten / stoppen (F8)',click:()=>send('hotkey-toggle')},
    {label:en?'Save replay clip (F9)':'Replay-Clip speichern (F9)',click:()=>send('hotkey-replay')},
    {type:'separator'},
    {label:en?'Quit':'Beenden',click:()=>{isQuitting=true;app.quit();}}
  ]));
}
function createTray() {
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="#df4053"/><circle cx="16" cy="16" r="7" fill="#fff"/></svg>';
  const iconPath=path.join(__dirname,'../build/ksr-icon.png');
  const bucketIcon=nativeImage.createFromPath(iconPath);
  tray=new Tray(bucketIcon.isEmpty()?nativeImage.createFromDataURL('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)):bucketIcon);
  updateTrayMenu();
  tray.on('click',()=>{win?.show();win?.focus();});
}
if(gotSingleInstanceLock){app.on('second-instance',()=>{if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();});app.whenReady().then(()=>{writeStartupLog('APP_START', 'version=' + app.getVersion());try{const saved=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'hotkeys.json'),'utf8'));if(saved.keys){hotkeys={...hotkeys,...saved.keys};hotkeyBehavior={...hotkeyBehavior,...saved.behavior};hotkeyPressWindow=saved.pressWindow||450;}else{hotkeys={...hotkeys,...saved};}}catch{} try{appBehavior={...appBehavior,...JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'behavior.json'),'utf8'))};}catch{} try{appLanguage=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'app-language.json'),'utf8')).language==='de'?'de':'en';}catch{} createWindow();createOverlayWindow();createTray();app.on('activate',()=>{win?.show();win?.focus();});});}else{app.quit();}
app.on('before-quit',()=>{isQuitting=true;globalShortcut.unregisterAll();});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:language', (_e, language) => { appLanguage = language === 'de' ? 'de' : 'en'; try { fs.writeFileSync(path.join(app.getPath('userData'), 'app-language.json'), JSON.stringify({language:appLanguage}, null, 2)); } catch {} updateTrayMenu(); return appLanguage; });
ipcMain.handle('app:behavior', (_e, next = {}) => { appBehavior = { ...appBehavior, ...next }; try { fs.writeFileSync(path.join(app.getPath('userData'), 'behavior.json'), JSON.stringify(appBehavior, null, 2)); } catch {} registerHotkeys(); if (!appBehavior.desktopOverlay) { overlayWin?.hide(); } return appBehavior; });
ipcMain.on('overlay:update', (_e, data = {}) => { if (!appBehavior.desktopOverlay) return; overlayUpdate(data); if (data.visible) { if (overlayWin && !overlayWin.isVisible()) overlayWin.showInactive(); } else if (overlayWin?.isVisible() && !data.recording && !data.message) overlayWin.hide(); });
ipcMain.handle('background:load', async () => null);
ipcMain.handle('capture:sources',async()=>{const ss=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:320,height:180},fetchWindowIcons:true});return ss.map(s=>({id:s.id,name:s.name,type:s.id.startsWith('screen:')?'screen':'window'}));});
ipcMain.handle('capture:source',async(_e,id)=>{const ss=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1,height:1}});const s=ss.find(x=>x.id===id);if(!s)throw Error(appLanguage==='en'?'Recording source not found.':'Aufnahmequelle nicht gefunden.');return{id:s.id,name:s.name,display:screen.getPrimaryDisplay().size};});
ipcMain.handle('hotkeys:get',()=>({keys:hotkeys,behavior:hotkeyBehavior,pressWindow:hotkeyPressWindow}));
ipcMain.handle('hotkeys:set',(_e,data)=>{const k=data?.keys||data;const values=[k?.toggle,k?.replay,k?.show,k?.screenshot].filter(Boolean);if(new Set(values.map(v=>String(v).trim().toLowerCase())).size!==values.length)throw Error(appLanguage==='en'?'Please assign a different key to each action.':'Bitte für jede Funktion eine andere Taste festlegen.');const previous={keys:{...hotkeys},behavior:{...hotkeyBehavior},pressWindow:hotkeyPressWindow};hotkeyBehavior={...hotkeyBehavior,...(data?.behavior||{})};hotkeyPressWindow=Math.max(200,Math.min(1500,Number(data?.pressWindow)||450));const failures=registerHotkeys(k);if(failures.length){hotkeys=previous.keys;hotkeyBehavior=previous.behavior;hotkeyPressWindow=previous.pressWindow;registerHotkeys();throw Error((appLanguage==='en'?'Could not register: ':'Konnte nicht registriert werden: ')+failures.join(', '));}try{fs.writeFileSync(path.join(app.getPath('userData'),'hotkeys.json'),JSON.stringify({keys:hotkeys,behavior:hotkeyBehavior,pressWindow:hotkeyPressWindow},null,2));}catch(e){console.error(e);}return{keys:hotkeys,behavior:hotkeyBehavior,pressWindow:hotkeyPressWindow};});
ipcMain.handle('library:list',()=>['clips','screenshots'].flatMap(kind=>fs.readdirSync(libraryDir(kind),{withFileTypes:true}).filter(x=>x.isFile()).map(x=>{const p=path.join(libraryDir(kind),x.name),st=fs.statSync(p);return{name:x.name,path:p,kind,size:st.size,modified:st.mtimeMs};})).sort((a,b)=>b.modified-a.modified));
ipcMain.handle('library:save-as',async(_e,{name,bytes,kind})=>{const safe=path.basename(String(name||'Export.bin')).replace(/[<>:"/\\\\|?*\\x00-\\x1F]/g,'_');const ext=path.extname(safe).toLowerCase();const filters=ext==='.png'?[{name:appLanguage==='en'?'PNG image':'PNG-Bild',extensions:['png']}]:ext==='.jpg'||ext==='.jpeg'?[{name:appLanguage==='en'?'JPEG image':'JPEG-Bild',extensions:['jpg','jpeg']}]:[{name:appLanguage==='en'?'Media file':'Medien-Datei',extensions:[ext.replace('.','')||'webm','mp4','mov','mkv']}];const result=await dialog.showSaveDialog(win,{title:appLanguage==='en'?'Save export':'Export speichern',defaultPath:safe,filters});if(result.canceled||!result.filePath)return{canceled:true};fs.writeFileSync(result.filePath,Buffer.from(bytes));return{name:path.basename(result.filePath),path:result.filePath,kind:kind||'clips',size:fs.statSync(result.filePath).size,modified:Date.now()};});
ipcMain.handle('library:save',(_e,{kind,name,bytes})=>{if(!['clips','screenshots'].includes(kind))throw Error(appLanguage==='en'?'Invalid media type.':'Ungültiger Medientyp.');const safe=path.basename(String(name||'Aufnahme.bin')).replace(/[<>:"/\\|?*\x00-\x1F]/g,'_');const dir=libraryDir(kind);let target=path.join(dir,safe);if(fs.existsSync(target)){const ext=path.extname(safe),stem=path.basename(safe,ext);target=path.join(dir,stem+'-'+Date.now()+ext);}fs.writeFileSync(target,Buffer.from(bytes));return{name:path.basename(target),path:target,kind,size:fs.statSync(target).size,modified:Date.now()};});
ipcMain.handle('library:read',(_e,p)=>{const roots=['clips','screenshots'].map(k=>path.resolve(libraryDir(k)));const resolved=path.resolve(String(p||''));if(!roots.some(d=>resolved.startsWith(d+path.sep)))throw Error(appLanguage==='en'?'Invalid media path.':'Ungültiger Medienpfad.');if(!fs.existsSync(resolved)||!fs.statSync(resolved).isFile())throw Error(appLanguage==='en'?'File not found.':'Datei nicht gefunden.');const ext=path.extname(resolved).toLowerCase();const mimeMap={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.mkv':'video/x-matroska','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg'};return{name:path.basename(resolved),mime:mimeMap[ext]||'application/octet-stream',bytes:fs.readFileSync(resolved)};});
ipcMain.handle('library:open',(_e,p)=>shell.openPath(p));
ipcMain.handle('library:reveal',(_e,p)=>shell.showItemInFolder(p));
ipcMain.handle('library:delete',(_e,p)=>{const roots=['clips','screenshots'].map(k=>libraryDir(k));const resolved=path.resolve(p);if(!roots.some(d=>resolved.startsWith(d+path.sep)))throw Error(appLanguage==='en'?'Invalid save path.':'Ungültiger Speicherpfad.');if(fs.existsSync(resolved))fs.unlinkSync(resolved);return true;});
ipcMain.handle('library:folder',(_e,kind)=>shell.openPath(libraryDir(kind)));
ipcMain.handle('app:minimize',()=>win?.minimize());ipcMain.handle('app:maximize-toggle',()=>{if(win?.isMaximized())win.unmaximize();else win?.maximize();});ipcMain.handle('app:hide',()=>{if(appBehavior.closeToTray)win?.hide();else{isQuitting=true;app.quit();}});ipcMain.handle('app:show',()=>{win?.show();win?.focus();});ipcMain.handle('app:quit',()=>{isQuitting=true;app.quit();});

ipcMain.handle('update:check',async()=>{if(!app.isPackaged){updateStatus('dev');return{status:'dev'};}try{await autoUpdater.checkForUpdates();return{status:'checking'};}catch(e){updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:download',async()=>{try{await autoUpdater.downloadUpdate();return{status:'downloading'};}catch(e){updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:install',()=>autoUpdater.quitAndInstall());
