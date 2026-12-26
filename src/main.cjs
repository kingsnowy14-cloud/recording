const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer, screen, session, nativeImage, shell, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');

// Keep hardware acceleration enabled: desktop video capture uses Chromium's GPU pipeline.
// Keep the main capture renderer scheduled while recording behind other applications.
const fs = require('node:fs');
const { execFile, spawn } = require('node:child_process');
const ffmpegPackagePath = require('ffmpeg-static');
let win, tray, overlayWin, captureWin, isQuitting = false, appLanguage = 'en', rendererReady = false, selectedCaptureSourceId = null, selectedCaptureDisplayId = null;
function buildNativeWatermarkFilter(inputIndex, size, opacity, position, splitRecording){
 if(position!=='tile')return `[${inputIndex}:v][vbase]scale2ref=w=main_w*${size}:h=ow/mdar[wm][base];[wm]format=rgba,colorchannelmixer=aa=${opacity}[wmalpha];[base][wmalpha]overlay=${position.endsWith('left')?'24':'W-w-24'}:${position.startsWith('top')?'24':'H-h-24'}:format=auto${splitRecording?',split=2[vrec][vprevbase]':'[vprevbase]'}`;
 const count=25, labels=Array.from({length:count},(_,i)=>`[wm${i}]`).join('');
 let graph=`[${inputIndex}:v][vbase]scale2ref=w=main_w*${size}:h=ow/mdar[wm][base];[wm]format=rgba,colorchannelmixer=aa=${opacity},split=${count}${labels}`;
 let current='base';
 for(let i=0;i<count;i++){
  const col=i%5,row=Math.floor(i/5),out=i===count-1?'tiled':'tile'+i;
  graph+=`;[${current}][wm${i}]overlay=x='W*${col/4}-w/2':y='H*${row/4}-h/2':format=auto[${out}]`;
  current=out;
 }
 return graph+(splitRecording?';[tiled]split=2[vrec][vprevbase]':';[tiled]null[vprevbase]');
}
function saveAdminWatermarkData(dataUrl){
 if(typeof dataUrl!=='string'||!dataUrl)return null;
 const match=dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
 if(!match)throw new Error('Das Admin-Wasserzeichen muss PNG, JPG oder WebP sein.');
 const bytes=Buffer.from(match[2],'base64');
 if(!bytes.length||bytes.length>1500000)throw new Error('Das Admin-Wasserzeichen darf höchstens 1,5 MB groß sein.');
 const extension=match[1]==='jpeg'?'jpg':match[1];
 const file=path.join(app.getPath('userData'),'admin-watermark.'+extension);
 fs.writeFileSync(file,bytes);
 return file;
}
let nativeCaptureProcess = null, nativeCaptureOutput = null, nativeCaptureClose = null, nativeCaptureError = '';
let nativePreviewProcess = null, nativePreviewOutput = null, nativePreviewTimer = null, nativePreviewMtime = 0;
function stopNativePreviewProcess(){if(nativePreviewTimer){clearInterval(nativePreviewTimer);nativePreviewTimer=null;}if(nativePreviewProcess){try{nativePreviewProcess.kill();}catch{}nativePreviewProcess=null;}if(nativePreviewOutput){try{fs.rmSync(nativePreviewOutput,{force:true});}catch{}nativePreviewOutput=null;}nativePreviewMtime=0;}
function startNativePreviewFeed(file){if(nativePreviewTimer)clearInterval(nativePreviewTimer);nativePreviewOutput=file;nativePreviewMtime=0;nativePreviewTimer=setInterval(()=>{try{if(!win||win.isDestroyed()||!fs.existsSync(file))return;const stat=fs.statSync(file);if(stat.size<500||stat.mtimeMs===nativePreviewMtime)return;nativePreviewMtime=stat.mtimeMs;const data=fs.readFileSync(file).toString('base64');win.webContents.send('native-capture:preview','data:image/jpeg;base64,'+data);}catch{}},100);}
const pendingHotkeyActions = [];
let appBehavior = { hotkeysWhenHidden: true, desktopOverlay: true, closeToTray: true };
let overlayReady = false, lastOverlayState = { visible: false, recording: false, message: '' };
function overlayUpdate(data = {}) {
  lastOverlayState = { ...lastOverlayState, ...data, language: appLanguage };
  if (overlayReady && overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:update', lastOverlayState);
}
const gotSingleInstanceLock = app.requestSingleInstanceLock();
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
function updateStatus(status, data = {}) { send('update:status', { status, ...data }); }
autoUpdater.on('checking-for-update', () => updateStatus('checking'));
autoUpdater.on('update-available', info => updateStatus('available', { version: info.version }));
autoUpdater.on('update-not-available', info => updateStatus('latest', { version: info.version }));
autoUpdater.on('download-progress', p => updateStatus('progress', { percent: Math.round(p.percent) }));
autoUpdater.on('update-downloaded', info => { console.log('KSR_UPDATE_DOWNLOADED', JSON.stringify({currentVersion:app.getVersion(),targetVersion:info.version,at:new Date().toISOString()})); updateStatus('downloaded', { version: info.version }); });
autoUpdater.on('error', e => updateStatus('error', { message: e.message }));
let hotkeys = { toggle: 'F8', replay: 'F9', show: 'F10', screenshot: 'F7', overlay: 'F6' };
let hotkeyBehavior = { toggle: 'single', replay: 'single', show: 'single', screenshot: 'single', overlay: 'single' };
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
  if (channel === 'hotkey-show' || channel === 'hotkey-overlay') { send(channel); return; }
  if (!appBehavior.hotkeysWhenHidden && (!win || win.isDestroyed() || !win.isVisible())) return;
  send(channel);
}
function dispatchHotkey(channel) {
  const name = channel.replace('hotkey-', ''), behavior = hotkeyBehavior[name] || 'single';
  if (behavior !== 'double') { fireHotkey(channel); return; }
  const previous = hotkeyPressState.get(channel);
  if (previous) { clearTimeout(previous); hotkeyPressState.delete(channel); fireHotkey(channel); return; }
  const timer = setTimeout(() => { hotkeyPressState.delete(channel); }, hotkeyPressWindow);
  hotkeyPressState.set(channel, timer);
}
function normalizeSingleKey(value) {
  const raw = String(value || '').trim();
  if (/^[a-z0-9]$/i.test(raw)) return raw.toUpperCase();
  if (/^F(?:[1-9]|1[01])$/i.test(raw)) return raw.toUpperCase();
  const names = { SPACE:'Space', TAB:'Tab', ENTER:'Enter', ESC:'Esc', ESCAPE:'Esc', BACKSPACE:'Backspace', DELETE:'Delete', INSERT:'Insert', HOME:'Home', END:'End', PAGEUP:'PageUp', PAGEDOWN:'PageDown', UP:'Up', DOWN:'Down', LEFT:'Left', RIGHT:'Right' };
  return names[raw.toUpperCase()] || null;
}
function normalizeHotkey(value) {
  const parts=String(value||'').split('+').map(part=>part.trim()).filter(Boolean);
  if(!parts.length)return null;
  const key=normalizeSingleKey(parts.pop());
  if(!key)return null;
  const aliases={CTRL:'Control',CONTROL:'Control',ALT:'Alt',SHIFT:'Shift',CMD:'Super',COMMAND:'Super',WIN:'Super',WINDOWS:'Super',SUPER:'Super',COMMANDORCONTROL:'CommandOrControl'};
  const modifiers=[];
  for(const part of parts){const mod=aliases[part.toUpperCase()];if(!mod||modifiers.includes(mod))return null;modifiers.push(mod);}
  const order=['CommandOrControl','Control','Alt','Shift','Super'];
  modifiers.sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  return [...modifiers,key].join('+');
}
let hotkeyFailures = [], hotkeyLocalOnly = [], hotkeyFallbacks = {};
function registerHotkeys(next = hotkeys) {
  globalShortcut.unregisterAll();
  hotkeys = { ...hotkeys, ...next };
  hotkeyFallbacks = {};
  const names=['toggle','replay','show','screenshot','overlay'];
  const seen = new Set(), failures = [], localOnly = [];
  for (const name of names) {
    const requested=normalizeHotkey(hotkeys[name]);
    const channel='hotkey-'+name;
    if(!requested||seen.has(requested)){failures.push(String(hotkeys[name]||''));continue;}
    seen.add(requested);
    if(hotkeyBehavior[name]==='hold'){localOnly.push(requested);hotkeys[name]=requested;continue;}
    const handler=()=>dispatchHotkey(channel);
    try {
      if(globalShortcut.register(requested,handler)){hotkeys[name]=requested;continue;}
      const base=requested.split('+').pop();
      // Conflict fallback is deliberately Control + the selected base key only.
      const assignedCandidate='Control+'+base;
      let assigned=null;
      if(assignedCandidate&&assignedCandidate!==requested){try{if(globalShortcut.register(assignedCandidate,handler))assigned=assignedCandidate;}catch{}}
      const pretty='Strg + '+base;
      const actionNames = appLanguage === 'en'
        ? {toggle:'start/stop recording',replay:'save replay',show:'open the app',screenshot:'take a screenshot',overlay:'show/hide the counter'}
        : {toggle:'die Aufnahme zu starten/stoppen',replay:'den Replay-Clip zu speichern',show:'die App zu öffnen',screenshot:'einen Screenshot zu machen',overlay:'den Counter ein-/auszublenden'};
      const actionName = actionNames[name] || (appLanguage === 'en' ? 'run this action' : 'diese Aktion auszuführen');
      const notice=assigned
        ? (appLanguage === 'en'
          ? 'Hotkey already in use! Press '+pretty+' to '+actionName+'.'
          : 'Hotkey bereits belegt! Drücke '+pretty+', um '+actionName+'.')
        : (appLanguage === 'en'
          ? 'Hotkey already in use! '+pretty+' is also occupied. Choose another key.'
          : 'Hotkey bereits belegt! Auch '+pretty+' ist belegt. Bitte wähle eine andere Taste.');
      overlayUpdate({message:notice,visible:true,manual:false,hotkeyNotice:true});
      if(overlayReady&&overlayWin&&!overlayWin.isDestroyed())overlayWin.showInactive();
      setTimeout(()=>{if(lastOverlayState.hotkeyNotice&&lastOverlayState.message===notice){const stillVisible=!!(lastOverlayState.recording||lastOverlayState.replay||lastOverlayState.manual);overlayUpdate({message:'',visible:stillVisible,hotkeyNotice:false});if(!stillVisible&&overlayWin&&!overlayWin.isDestroyed())overlayWin.hide();}},10000);
      if(assigned){hotkeyFallbacks[requested]=assigned;hotkeys[name]=assigned;console.warn('KSR shortcut conflict; using',assigned,'instead of',requested);}
      else{failures.push(requested);hotkeys[name]=requested;console.warn('KSR shortcut unavailable:',requested);}
    }catch(e){failures.push(requested);console.warn('KSR shortcut unavailable:',requested,e.message);}
  }
  hotkeyFailures=failures;
  hotkeyLocalOnly=localOnly;
  return failures;
}
function getOverlayDisplay() { return screen.getAllDisplays().find(d => selectedCaptureDisplayId && String(d.id) === String(selectedCaptureDisplayId)) || screen.getPrimaryDisplay(); }
function positionOverlayWindow() {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const area = getOverlayDisplay().bounds;
  const width = Math.max(320, area.width - 24);
  const height = 176;
  overlayWin.setBounds({ x: Math.round(area.x + 12), y: Math.round(area.y + 12), width, height });
}
function createOverlayWindow() {
  const area = getOverlayDisplay().bounds;
  const width = Math.max(320, area.width - 24);
  const height = 176;
  overlayWin = new BrowserWindow({ width, height, x: area.x + 12, y: area.y + 12, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } });
  screen.on('display-metrics-changed', positionOverlayWindow);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  // Keep the overlay visible on the desktop, but exclude it from screen/window capture.
  overlayWin.setContentProtection(true);
  overlayWin.webContents.on('did-finish-load', () => {
    overlayReady = true;
    overlayWin.webContents.send('overlay:update', lastOverlayState);
    if ((appBehavior.desktopOverlay || lastOverlayState.manual || lastOverlayState.hotkeyNotice) && lastOverlayState.visible) overlayWin.showInactive();
  });
  overlayWin.on('closed', () => { overlayReady = false; overlayWin = null; });
  overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
}
let captureReady = false;
const captureReadyWaiters = [];
function waitForCaptureReady() {
  if (captureReady && captureWin && !captureWin.isDestroyed()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Der separate Aufnahmeprozess wurde nicht bereit.')), 12000);
    captureReadyWaiters.push(() => { clearTimeout(timer); resolve(); });
  });
}
function ensureCaptureWindow() {
  if (captureWin && !captureWin.isDestroyed() && captureWin.webContents && !captureWin.webContents.isDestroyed()) {
    return waitForCaptureReady();
  }
  return new Promise((resolve, reject) => {
    captureReady = false;
    captureWin = new BrowserWindow({ width: 320, height: 240, show: false, backgroundColor: '#000000', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const ready = waitForCaptureReady();
    captureWin.webContents.on('render-process-gone', (_event, details = {}) => {
      captureReady = false;
      const failure = { reason: details.reason || 'unknown', exitCode: details.exitCode ?? null, at: new Date().toISOString() };
      writeDiagnostic('CAPTURE_RENDERER_GONE', JSON.stringify(failure));
      send('capture:signal', { type: 'error', message: 'Der separate Aufnahmeprozess ist abgestürzt.' });
    });
    captureWin.webContents.on('did-fail-load', (_event, code, description) => {
      writeDiagnostic('CAPTURE_LOAD_FAILED', JSON.stringify({ code, description }));
      reject(new Error('Das separate Aufnahmefenster konnte nicht geladen werden: ' + description));
    });
    captureWin.on('closed', () => { captureReady = false; captureWin = null; });
    captureWin.loadFile(path.join(__dirname, 'capture.html')).catch(reject);
    ready.then(resolve, reject);
  });
}
function createWindow() {
  win = new BrowserWindow({width:1440,height:960,minWidth:900,minHeight:680,backgroundColor:'#050b18',icon:path.join(__dirname,'../build/ksr-icon.png'),show:false,frame:false,autoHideMenuBar:true,alwaysOnTop:false,skipTaskbar:false,title:'KingSnowy Recording',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    while (pendingHotkeyActions.length) { const [channel, payload] = pendingHotkeyActions.shift(); send(channel, payload); }
    registerHotkeys();
  });
  win.webContents.on('console-message', (_event, details = {}) => { const entry={level:details.level,message:details.message,line:details.lineNumber,sourceId:details.sourceId}; console.log('RENDERER_CONSOLE',JSON.stringify(entry)); writeDiagnostic('RENDERER',JSON.stringify(entry)); });
  app.on('child-process-gone', (_event, details = {}) => { const failure={type:details.type||'unknown',reason:details.reason||'unknown',exitCode:details.exitCode??null,serviceName:details.serviceName||null,at:new Date().toISOString()}; writeDiagnostic('CHILD_PROCESS_GONE',JSON.stringify(failure)); });
  win.webContents.on('render-process-gone', (_event, details = {}) => {
    rendererReady = false;
    const failure = { version: app.getVersion(), reason: details.reason || 'unknown', exitCode: details.exitCode ?? null, serviceName: details.serviceName || null, at: new Date().toISOString() };
    console.error('KSR renderer process exited; automatic restart/reload is disabled', failure);
    writeDiagnostic('RENDER_PROCESS_GONE', JSON.stringify(failure));
  });
  win.loadFile(path.join(__dirname,'index.html'));
  win.on('close', event => { if (isQuitting) return; if (appBehavior.closeToTray) { event.preventDefault(); win.hide(); } else { isQuitting = true; app.quit(); } });
  win.once('ready-to-show',()=>{win.maximize();win.show();win.focus();});
  // Hotkeys are registered once after the renderer has loaded.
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
if(gotSingleInstanceLock){app.on('second-instance',()=>{if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();});app.whenReady().then(()=>{const startup={version:app.getVersion(),packaged:app.isPackaged,exe:process.execPath,appPath:app.getAppPath(),userData:app.getPath('userData'),resourcesPath:process.resourcesPath,platform:process.platform,arch:process.arch,at:new Date().toISOString()};console.log('KSR_APP_START',JSON.stringify(startup));writeDiagnostic('APP_START',JSON.stringify(startup));session.defaultSession.setDisplayMediaRequestHandler(async(_request,callback)=>{try{const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1,height:1}});const source=sources.find(item=>item.id===selectedCaptureSourceId);if(!source)return callback({});callback({video:source});}catch(error){console.error('KSR display capture source error:',error);callback({});}});try{const saved=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'hotkeys.json'),'utf8'));if(saved.keys){hotkeys={...hotkeys,...saved.keys};for(const name of ['toggle','replay','show','screenshot','overlay'])hotkeys[name]=normalizeHotkey(hotkeys[name])||({toggle:'F8',replay:'F9',show:'F10',screenshot:'F7',overlay:'F6'})[name];hotkeyBehavior={...hotkeyBehavior,...saved.behavior};hotkeyPressWindow=saved.pressWindow||450;}else{hotkeys={...hotkeys,...saved};}}catch{} try{appBehavior={...appBehavior,...JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'behavior.json'),'utf8'))};}catch{} try{appLanguage=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'app-language.json'),'utf8')).language==='de'?'de':'en';}catch{} createWindow();createOverlayWindow();createTray();app.on('activate',()=>{win?.show();win?.focus();});});}else{app.quit();}
app.on('before-quit',()=>{isQuitting=true;globalShortcut.unregisterAll();});
const diagnosticLogPath=()=>path.join(app.getPath('userData'),'diagnostics.log');
function writeDiagnostic(level,message){
 try{fs.appendFileSync(diagnosticLogPath(),`[${new Date().toISOString()}] ${level} ${String(message).slice(0,12000)}\n`,'utf8');}catch{}
}
process.on('uncaughtException',error=>writeDiagnostic('UNCAUGHT',error?.stack||error));
process.on('unhandledRejection',error=>writeDiagnostic('UNHANDLED',error?.stack||error));
ipcMain.on('diagnostic:event',(_event,payload={})=>{
 const safe={stage:String(payload.stage||'unknown').slice(0,100),detail:String(payload.detail||'').slice(0,4000),at:new Date().toISOString()};
 writeDiagnostic('CAPTURE',JSON.stringify(safe));
});
const KSR_ADMIN_DISCORD_ID='1493110334280564807';
ipcMain.handle('admin:get-diagnostics',async(_event,userId)=>{
 if(String(userId||'')!==KSR_ADMIN_DISCORD_ID)throw new Error('Keine Administratorberechtigung.');
 const log=diagnosticLogPath();
 const body=fs.existsSync(log)?fs.readFileSync(log,'utf8'):'Noch keine Diagnoseereignisse aufgezeichnet.';
 return {text:[`KSR Diagnoseprotokoll · Version ${app.getVersion()}`,`Plattform: ${process.platform} ${process.arch}`,`Aktualisiert: ${new Date().toLocaleString()}`,'',body].join('\n')};
});
ipcMain.handle('admin:export-diagnostics',async()=>{
 const log=diagnosticLogPath();
 const result=await dialog.showSaveDialog(win,{title:appLanguage==='en'?'Export diagnostic log':'Diagnoseprotokoll exportieren',defaultPath:`KSR-Diagnose-${new Date().toISOString().replace(/[:.]/g,'-')}.txt`,filters:[{name:'Textdatei',extensions:['txt']}]});
 if(result.canceled||!result.filePath)return{canceled:true};
 const header=[`KSR Diagnoseprotokoll`,`Version: ${app.getVersion()}`,`Plattform: ${process.platform} ${process.arch}`,`Zeit: ${new Date().toISOString()}`,'' ].join('\\n');
 const body=fs.existsSync(log)?fs.readFileSync(log,'utf8'):'Noch keine Diagnoseereignisse aufgezeichnet.';
 fs.writeFileSync(result.filePath,header+body,'utf8');
 return{name:path.basename(result.filePath)};
});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:open-external', async (_e, url) => { const parsed = new URL(String(url || '')); if (parsed.protocol !== 'https:' || !['ksr.up.railway.app','ksr-videos.up.railway.app','kingsnowy-bot.up.railway.app','discord.com'].includes(parsed.hostname)) throw Error('External link not allowed.'); return shell.openExternal(parsed.toString()); });
ipcMain.handle('app:language', (_e, language) => { appLanguage = language === 'de' ? 'de' : 'en'; try { fs.writeFileSync(path.join(app.getPath('userData'), 'app-language.json'), JSON.stringify({language:appLanguage}, null, 2)); } catch {} updateTrayMenu(); return appLanguage; });
ipcMain.handle('app:behavior', (_e, next = {}) => { appBehavior = { ...appBehavior, ...next }; try { fs.writeFileSync(path.join(app.getPath('userData'), 'behavior.json'), JSON.stringify(appBehavior, null, 2)); } catch {} registerHotkeys(); if (!appBehavior.desktopOverlay) { overlayWin?.hide(); } return appBehavior; });
ipcMain.on('overlay:update', (_e, data = {}) => { if (!appBehavior.desktopOverlay && !data.manual && !data.message) { if(overlayWin?.isVisible())overlayWin.hide(); return; } overlayUpdate(data); if (data.visible) { overlayWin?.setAlwaysOnTop(true,'screen-saver'); if (overlayWin && !overlayWin.isVisible()) overlayWin.showInactive(); } else if (overlayWin?.isVisible() && !data.recording && !data.message) overlayWin.hide(); });
ipcMain.handle('background:load', async () => null);
ipcMain.handle('capture:foreground-title', async () => {
  if (process.platform !== 'win32') return '';
  const script = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; using System.Text; public static class KsrForegroundWindow { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count); }'; $h=[KsrForegroundWindow]::GetForegroundWindow(); $b=New-Object System.Text.StringBuilder 512; [void][KsrForegroundWindow]::GetWindowText($h,$b,$b.Capacity); [Console]::Write($b.ToString())`;
  return await new Promise(resolve => execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:1800,maxBuffer:4096},(error,stdout)=>resolve(error?'':String(stdout||'').trim())));
});
ipcMain.handle('capture:isolated-switch', async (_event, config = {}) => {
  if (!captureWin || captureWin.isDestroyed()) throw new Error('Separater Aufnahmeprozess ist nicht verfügbar.');
  captureWin.webContents.send('capture:command', { action: 'switch', sourceId: config.sourceId, fps: config.fps });
  return { requested: true };
});
ipcMain.handle('capture:isolated-start', async (_event, config = {}) => {
  await ensureCaptureWindow();
  if (!captureWin || captureWin.isDestroyed()) throw new Error('Separater Aufnahmeprozess ist nicht verfügbar.');
  captureWin.webContents.send('capture:command', { action: 'start', sourceId: config.sourceId, fps: config.fps, systemAudio: !!config.systemAudio });
  return { started: true };
});
ipcMain.on('capture:isolated-stop', () => { if (captureWin && !captureWin.isDestroyed()) captureWin.webContents.send('capture:command', { action: 'stop' }); });
ipcMain.on('capture:signal', (event, payload = {}) => {
  if (event.sender === captureWin?.webContents && payload.type === 'ready') {
    captureReady = true;
    writeDiagnostic('CAPTURE_PROCESS_READY', 'capture.js IPC listener ready');
    while (captureReadyWaiters.length) { try { captureReadyWaiters.shift()(); } catch {} }
    return;
  }
  if (event.sender === captureWin?.webContents) {
    if (win && !win.isDestroyed()) win.webContents.send('capture:signal', payload);
  } else if (event.sender === win?.webContents) {
    if (captureWin && !captureWin.isDestroyed()) captureWin.webContents.send('capture:signal', payload);
  }
});
ipcMain.handle('capture:sources',async(_e,requestedType='all')=>{const types=requestedType==='screen'?['screen']:requestedType==='window'?['window']:['screen','window'];const ss=await desktopCapturer.getSources({types,thumbnailSize:{width:0,height:0},fetchWindowIcons:false});return ss.map(s=>({id:s.id,name:s.name,type:s.id.startsWith('screen:')?'screen':'window'}));});
ipcMain.handle('capture:source',async(_e,id)=>{const ss=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1,height:1}});const s=ss.find(x=>x.id===id);if(!s)throw Error(appLanguage==='en'?'Recording source not found.':'Aufnahmequelle nicht gefunden.');selectedCaptureSourceId=s.id;selectedCaptureDisplayId=s.display_id||null;positionOverlayWindow();return{id:s.id,name:s.name,display:screen.getAllDisplays().find(d=>String(d.id)===String(selectedCaptureDisplayId))?.size||screen.getPrimaryDisplay().size};});
ipcMain.handle('hotkeys:get',()=>({keys:hotkeys,behavior:hotkeyBehavior,pressWindow:hotkeyPressWindow,failures:hotkeyFailures,localOnly:hotkeyLocalOnly,fallbacks:hotkeyFallbacks}));
ipcMain.on('hotkey:local',(_event,action)=>{if(['toggle','replay','show','screenshot','overlay'].includes(action))dispatchHotkey('hotkey-'+action);});
ipcMain.handle('hotkeys:set',(_e,data)=>{const k=data?.keys||data;const names=['toggle','replay','show','screenshot','overlay'];const normalized={};for(const name of names){const key=normalizeHotkey(k?.[name]);if(!key)throw Error(appLanguage==='en'?'Use one key or a modifier combination (Ctrl, Shift, Alt) plus one key. F12 is reserved.':'Nutze eine Taste oder eine Kombination aus Strg, Umschalt, Alt und einer Taste. F12 ist reserviert.');normalized[name]=key;}if(new Set(Object.values(normalized)).size!==names.length)throw Error(appLanguage==='en'?'Please assign a different key to each action.':'Bitte für jede Funktion eine andere Taste festlegen.');hotkeyBehavior={...hotkeyBehavior,...data?.behavior};for(const name of names)if(!['single','double','hold'].includes(hotkeyBehavior[name]))hotkeyBehavior[name]='single';hotkeyPressWindow=Math.max(250,Math.min(1200,Number(data?.pressWindow)||450));const failures=registerHotkeys(normalized);try{fs.writeFileSync(path.join(app.getPath('userData'),'hotkeys.json'),JSON.stringify({keys:hotkeys,behavior:hotkeyBehavior,pressWindow:hotkeyPressWindow},null,2));}catch(e){console.error(e);}return{keys:hotkeys,behavior:hotkeyBehavior,failures,fallbacks:hotkeyFallbacks,localOnly:hotkeyLocalOnly};});
function nativeGdigrabInputArgs(selected, fps) {
  const base = ['-f', 'gdigrab', '-framerate', String(fps), '-draw_mouse', '1'];
  if (!selected.id.startsWith('screen:')) return [...base, '-i', 'title=' + selected.name];
  const displays = screen.getAllDisplays();
  const display = displays.find(item => String(item.id) === String(selected.display_id));
  if (!display) throw new Error('Der ausgewählte Bildschirm wurde nicht gefunden. Bitte Quelle neu auswählen.');
  // gdigrab offsets are relative to the virtual desktop's top-left corner,
  // while Electron reports display positions relative to the primary display.
  const physicalLeft = displays.map(item => Math.round(item.bounds.x * (Number(item.scaleFactor) || 1)));
  const physicalTop = displays.map(item => Math.round(item.bounds.y * (Number(item.scaleFactor) || 1)));
  const virtualLeft = Math.min(0, ...physicalLeft);
  const virtualTop = Math.min(0, ...physicalTop);
  const scale = Number(display.scaleFactor) || 1;
  const x = Math.round(display.bounds.x * scale) - virtualLeft;
  const y = Math.round(display.bounds.y * scale) - virtualTop;
  const width = Math.round(display.bounds.width * scale), height = Math.round(display.bounds.height * scale);
  writeDiagnostic('NATIVE_SCREEN_REGION', JSON.stringify({ sourceId: selected.id, displayId: selected.display_id, x, y, width, height, virtualLeft, virtualTop, bounds: display.bounds, scale }));
  return [...base, '-offset_x', String(x), '-offset_y', String(y), '-video_size', width + 'x' + height, '-i', 'desktop'];
}
ipcMain.handle('native-capture:start', async (_event, config = {}) => {
  if (process.platform !== 'win32') throw new Error('Die native Aufnahme ist derzeit nur unter Windows verfügbar.');
  if (nativeCaptureProcess) throw new Error('Es läuft bereits eine native Aufnahme.');
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false });
  const requestedIds = Array.isArray(config.sourceIds) ? [...new Set(config.sourceIds.map(String))].slice(0, 4) : [String(config.sourceId || '')];
  const requestedItems = requestedIds.map(id => sources.find(item => item.id === id)).filter(Boolean);
  // Capture exactly one selected source at a time; never compose multiple windows
  // into one simultaneous recording.
  const selectedItems = requestedItems.slice(0, 1);
  if (!selectedItems.length) throw new Error('Die ausgewählte Aufnahmequelle wurde nicht gefunden.');
  if (selectedItems.length > 4) throw new Error('Bitte wähle höchstens vier Fenster gleichzeitig aus.');
  let executable = ffmpegPackagePath;
  if (!executable) throw new Error('Die native Aufnahme-Komponente ist nicht installiert.');
  executable = executable.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  if (!fs.existsSync(executable)) throw new Error('Die native Aufnahme-Komponente fehlt.');
  stopNativePreviewProcess();
  const fps = Math.max(1, Math.min(60, Number(config.fps) || 30));
   const targetBitrate = Math.max(2500000, Math.min(40000000, Number(config.bitrate) || 12000000));
   const qualityCrf = targetBitrate >= 20000000 ? '16' : targetBitrate >= 14000000 ? '18' : targetBitrate >= 9000000 ? '20' : targetBitrate >= 5000000 ? '22' : '25';
  const output = path.join(app.getPath('temp'), 'ksr-capture-' + Date.now() + '.mp4');
  const previewOutput = path.join(app.getPath('temp'), 'ksr-preview-' + Date.now() + '.jpg');
  const args = ['-y', '-hide_banner', '-loglevel', 'warning'];
  for (const selected of selectedItems) args.push(...nativeGdigrabInputArgs(selected, fps));
  const watermarkPath=saveAdminWatermarkData(config.watermarkDataUrl);
  if(watermarkPath)args.push('-loop','1','-i',watermarkPath);
  const watermarkOptions=config.watermarkOptions||{};
  const watermarkSize=Math.max(5,Math.min(40,Number(watermarkOptions.size)||18))/100;
  const watermarkOpacity=Math.max(10,Math.min(100,Number(watermarkOptions.opacity)||70))/100;
  const watermarkPosition=String(watermarkOptions.position||'bottom-right');
  const watermarkX=watermarkPosition.endsWith('left')?'24':'W-w-24';
  const watermarkY=watermarkPosition.startsWith('top')?'24':'H-h-24';
  const filters=[];
  if(selectedItems.length>1){
   for(let index=0;index<selectedItems.length;index++)filters.push(`[${index}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2[v${index}]`);
   const layout=selectedItems.map((_,index)=>index===0?'0_0':index===1?'w0_0':index===2?'0_h0':'w0_h0').join('|');
   const stackInputs=selectedItems.map((_,index)=>`[v${index}]`).join('');
   filters.push(`${stackInputs}xstack=inputs=${selectedItems.length}:layout=${layout}[vbase]`);
  }else filters.push('[0:v]null[vbase]');
  if(watermarkPath)filters.push(buildNativeWatermarkFilter(selectedItems.length,watermarkSize,watermarkOpacity,watermarkPosition,true));
  else filters.push('[vbase]split=2[vrec][vprevbase]');
  filters.push('[vprevbase]scale=1920:-1:flags=lanczos[vprev]');
  args.push('-filter_complex',filters.join(';'));
  const recordMap='[vrec]',previewMap='[vprev]';
  args.push('-map', recordMap, '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-threads', '0', '-crf', qualityCrf, '-maxrate', String(targetBitrate), '-bufsize', String(targetBitrate * 2), '-pix_fmt', 'yuv420p', '-r', String(fps), '-fps_mode', 'cfr', '-movflags', '+faststart', output, '-map', previewMap, '-an', '-q:v', '4', '-r', '5', '-f', 'image2', '-update', '1', previewOutput);
  nativeCaptureError = '';
  const child = spawn(executable, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  nativeCaptureProcess = child;
  nativeCaptureOutput = output;
  nativeCaptureClose = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  child.stderr.on('data', chunk => { nativeCaptureError = (nativeCaptureError + chunk.toString()).slice(-5000); });
  child.once('error', error => { nativeCaptureError = error.message; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Zeitüberschreitung beim Start der nativen Aufnahme.')), 8000);
      child.once('spawn', () => { clearTimeout(timer); resolve(); });
      child.once('error', error => { clearTimeout(timer); reject(error); });
    });
    await new Promise(resolve => setTimeout(resolve, 700));
    if (child.exitCode !== null) {
      const result = await nativeCaptureClose;
      throw new Error('FFmpeg wurde beendet (' + result.code + '). ' + nativeCaptureError);
    }
  } catch (error) {
    try { child.kill(); } catch {}
    nativeCaptureProcess = null; nativeCaptureOutput = null; nativeCaptureClose = null;
    throw new Error('Native Bildschirmaufnahme konnte nicht starten: ' + error.message);
  }
  startNativePreviewFeed(previewOutput);
  writeDiagnostic('NATIVE_CAPTURE_STARTED', JSON.stringify({ sourceCount: selectedItems.length, sourceTypes: selectedItems.map(item => item.id.startsWith('screen:') ? 'screen' : 'window'), fps, targetBitrate, qualityCrf, preview: true, outputFps: fps, encoderPreset: 'ultrafast', previewFps: 5 }));
  return { started: true };
});
ipcMain.handle('native-capture:preview-start', async (_event, config = {}) => {
  if (process.platform !== 'win32') throw new Error('Native Vorschau ist derzeit nur unter Windows verfügbar.');
  if (nativeCaptureProcess) return { started: true, recording: true };
  stopNativePreviewProcess();
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false });
  const requestedIds = Array.isArray(config.sourceIds) ? [...new Set(config.sourceIds.map(String))].slice(0, 4) : [String(config.sourceId || '')];
  const selectedItems = requestedIds.map(id => sources.find(item => item.id === id)).filter(Boolean).slice(0, 1);
  if (!selectedItems.length) throw new Error('Die ausgewählte Vorschauquelle wurde nicht gefunden.');
  if (selectedItems.length > 4) throw new Error('Bitte wähle höchstens vier Fenster gleichzeitig aus.');
  let executable = ffmpegPackagePath;
  if (!executable) throw new Error('Die native Vorschau-Komponente ist nicht installiert.');
  executable = executable.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  if (!fs.existsSync(executable)) throw new Error('Die native Vorschau-Komponente fehlt.');
  const output = path.join(app.getPath('temp'), 'ksr-preview-' + Date.now() + '.jpg');
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (const selected of selectedItems) args.push(...nativeGdigrabInputArgs(selected, 10));
  const watermarkPath=saveAdminWatermarkData(config.watermarkDataUrl);
  if(watermarkPath)args.push('-loop','1','-i',watermarkPath);
  const watermarkOptions=config.watermarkOptions||{};
  const watermarkSize=Math.max(5,Math.min(40,Number(watermarkOptions.size)||18))/100;
  const watermarkOpacity=Math.max(10,Math.min(100,Number(watermarkOptions.opacity)||70))/100;
  const watermarkPosition=String(watermarkOptions.position||'bottom-right');
  const watermarkX=watermarkPosition.endsWith('left')?'24':'W-w-24';
  const watermarkY=watermarkPosition.startsWith('top')?'24':'H-h-24';
  const filters=[];
  if(selectedItems.length>1){
   for(let index=0;index<selectedItems.length;index++)filters.push(`[${index}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2[v${index}]`);
   const layout=selectedItems.map((_,index)=>index===0?'0_0':index===1?'w0_0':index===2?'0_h0':'w0_h0').join('|');
   const stackInputs=selectedItems.map((_,index)=>`[v${index}]`).join('');
   filters.push(`${stackInputs}xstack=inputs=${selectedItems.length}:layout=${layout}[vbase]`);
  }else filters.push('[0:v]null[vbase]');
  if(watermarkPath)filters.push(buildNativeWatermarkFilter(selectedItems.length,watermarkSize,watermarkOpacity,watermarkPosition,false));
  else filters.push('[vbase]null[vprevbase]');
  filters.push('[vprevbase]scale=1920:-1:flags=lanczos[vprev]');
  args.push('-filter_complex',filters.join(';'));
  const previewMap='[vprev]';
  args.push('-map', previewMap, '-an', '-q:v', '3', '-r', '10', '-f', 'image2', '-update', '1', output);
  const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  nativePreviewProcess = child;
  child.once('error', error => { writeDiagnostic('NATIVE_PREVIEW_ERROR', error.message); if (nativePreviewProcess === child) nativePreviewProcess = null; });
  child.once('close', () => { if (nativePreviewProcess === child) nativePreviewProcess = null; });
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Zeitüberschreitung beim Start der Vorschau.')), 6000); child.once('spawn', () => { clearTimeout(timer); resolve(); }); child.once('error', error => { clearTimeout(timer); reject(error); }); });
  startNativePreviewFeed(output);
  writeDiagnostic('NATIVE_PREVIEW_STARTED', JSON.stringify({ sourceCount: selectedItems.length }));
  return { started: true };
});
ipcMain.on('native-capture:preview-stop', () => { if (!nativeCaptureProcess) stopNativePreviewProcess(); });
ipcMain.handle('native-capture:screenshot', async (_event, config = {}) => {
  if (process.platform !== 'win32') throw new Error('Native Screenshots sind derzeit nur unter Windows verfügbar.');
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false });
  const selected = sources.find(item => item.id === config.sourceId);
  if (!selected) throw new Error('Die ausgewählte Aufnahmequelle wurde nicht gefunden.');
  let executable = ffmpegPackagePath;
  if (!executable) throw new Error('Die native Aufnahme-Komponente ist nicht installiert.');
  executable = executable.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  const output = path.join(app.getPath('temp'), 'ksr-shot-' + Date.now() + '.png');
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  args.push(...nativeGdigrabInputArgs(selected, 1), '-frames:v', '1', output);
  await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let errorText = '';
    child.stderr.on('data', chunk => { errorText = (errorText + chunk.toString()).slice(-3000); });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(errorText || 'Screenshot fehlgeschlagen (FFmpeg ' + code + ').')));
  });
  if (!fs.existsSync(output) || fs.statSync(output).size < 100) throw new Error('Screenshot wurde nicht erstellt.');
  const dir = libraryDir('screenshots');
  const name = 'KSR-Screenshot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
  const target = path.join(dir, name);
  fs.renameSync(output, target);
  return { name, path: target, kind: 'screenshots', size: fs.statSync(target).size, modified: Date.now() };
});
ipcMain.handle('native-capture:stop', async () => {
  const child = nativeCaptureProcess, output = nativeCaptureOutput, close = nativeCaptureClose;
  if (!child || !output) throw new Error('Es läuft keine native Aufnahme.');
  if(nativePreviewTimer){clearInterval(nativePreviewTimer);nativePreviewTimer=null;}
  try { child.stdin.write('q\n'); } catch {}
  const result = await Promise.race([close, new Promise(resolve => setTimeout(() => resolve({ timeout: true }), 12000))]);
  if (result.timeout) { try { child.kill(); } catch {} await close; }
  nativeCaptureProcess = null; nativeCaptureOutput = null; nativeCaptureClose = null;
  if(nativePreviewOutput){try{fs.rmSync(nativePreviewOutput,{force:true});}catch{}nativePreviewOutput=null;}
  nativePreviewMtime=0;
  if (!fs.existsSync(output) || fs.statSync(output).size < 1024) {
    try { fs.rmSync(output, { force: true }); } catch {}
    throw new Error('Die Aufnahme wurde nicht fertiggestellt. ' + nativeCaptureError);
  }
  const dir = libraryDir('clips');
  const name = 'KSR-Aufnahme-' + new Date().toISOString().replace(/[:.]/g, '-') + '.mp4';
  let target = path.join(dir, name);
  if (fs.existsSync(target)) target = path.join(dir, Date.now() + '-' + name);
  fs.renameSync(output, target);
  writeDiagnostic('NATIVE_CAPTURE_SAVED', JSON.stringify({ size: fs.statSync(target).size, exitCode: result.code ?? null }));
  return { name: path.basename(target), path: target, kind: 'clips', size: fs.statSync(target).size, modified: Date.now() };
});
ipcMain.on('native-capture:pause', () => { if (nativeCaptureProcess && !nativeCaptureProcess.killed) { try { nativeCaptureProcess.stdin.write('p'); } catch {} } });
ipcMain.handle('library:list',()=>['clips','screenshots'].flatMap(kind=>fs.readdirSync(libraryDir(kind),{withFileTypes:true}).filter(x=>x.isFile()).map(x=>{const p=path.join(libraryDir(kind),x.name),st=fs.statSync(p);return{name:x.name,path:p,kind,size:st.size,modified:st.mtimeMs};})).sort((a,b)=>b.modified-a.modified));
ipcMain.handle('library:save-as',async(_e,{name,bytes,kind})=>{const safe=path.basename(String(name||'Export.bin')).replace(/[<>:"/\\\\|?*\\x00-\\x1F]/g,'_');const ext=path.extname(safe).toLowerCase();const filters=ext==='.png'?[{name:appLanguage==='en'?'PNG image':'PNG-Bild',extensions:['png']}]:ext==='.jpg'||ext==='.jpeg'?[{name:appLanguage==='en'?'JPEG image':'JPEG-Bild',extensions:['jpg','jpeg']}]:[{name:appLanguage==='en'?'Media file':'Medien-Datei',extensions:[ext.replace('.','')||'webm','mp4','mov','mkv']}];const result=await dialog.showSaveDialog(win,{title:appLanguage==='en'?'Save export':'Export speichern',defaultPath:safe,filters});if(result.canceled||!result.filePath)return{canceled:true};fs.writeFileSync(result.filePath,Buffer.from(bytes));return{name:path.basename(result.filePath),path:result.filePath,kind:kind||'clips',size:fs.statSync(result.filePath).size,modified:Date.now()};});
ipcMain.handle('library:save',(_e,{kind,name,bytes})=>{if(!['clips','screenshots'].includes(kind))throw Error(appLanguage==='en'?'Invalid media type.':'Ungültiger Medientyp.');const safe=path.basename(String(name||'Aufnahme.bin')).replace(/[<>:"/\\|?*\x00-\x1F]/g,'_');const dir=libraryDir(kind);let target=path.join(dir,safe);if(fs.existsSync(target)){const ext=path.extname(safe),stem=path.basename(safe,ext);target=path.join(dir,stem+'-'+Date.now()+ext);}fs.writeFileSync(target,Buffer.from(bytes));return{name:path.basename(target),path:target,kind,size:fs.statSync(target).size,modified:Date.now()};});
ipcMain.handle('library:read',(_e,p)=>{const roots=['clips','screenshots'].map(k=>path.resolve(libraryDir(k)));const resolved=path.resolve(String(p||''));if(!roots.some(d=>resolved.startsWith(d+path.sep)))throw Error(appLanguage==='en'?'Invalid media path.':'Ungültiger Medienpfad.');if(!fs.existsSync(resolved)||!fs.statSync(resolved).isFile())throw Error(appLanguage==='en'?'File not found.':'Datei nicht gefunden.');const ext=path.extname(resolved).toLowerCase();const mimeMap={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.mkv':'video/x-matroska','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg'};return{name:path.basename(resolved),mime:mimeMap[ext]||'application/octet-stream',bytes:fs.readFileSync(resolved)};});
ipcMain.handle('library:open',(_e,p)=>shell.openPath(p));
ipcMain.handle('library:reveal',(_e,p)=>shell.showItemInFolder(p));
ipcMain.handle('library:delete',(_e,p)=>{const roots=['clips','screenshots'].map(k=>libraryDir(k));const resolved=path.resolve(p);if(!roots.some(d=>resolved.startsWith(d+path.sep)))throw Error(appLanguage==='en'?'Invalid save path.':'Ungültiger Speicherpfad.');if(fs.existsSync(resolved))fs.unlinkSync(resolved);return true;});
ipcMain.handle('library:folder',(_e,kind)=>shell.openPath(libraryDir(kind)));
ipcMain.handle('app:minimize',()=>win?.minimize());ipcMain.handle('app:maximize-toggle',()=>{if(win?.isMaximized())win.unmaximize();else win?.maximize();});ipcMain.handle('app:hide',()=>{if(appBehavior.closeToTray)win?.hide();else{isQuitting=true;app.quit();}});ipcMain.handle('app:show',()=>{win?.show();win?.focus();});ipcMain.handle('app:quit',()=>{isQuitting=true;app.quit();});

ipcMain.handle('update:check',async()=>{console.log('KSR_UPDATE_CHECK',JSON.stringify({version:app.getVersion(),packaged:app.isPackaged,at:new Date().toISOString()}));if(!app.isPackaged){updateStatus('dev');return{status:'dev'};}try{await autoUpdater.checkForUpdates();return{status:'checking'};}catch(e){updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:download',async()=>{try{console.log('KSR_UPDATE_DOWNLOAD_START',JSON.stringify({version:app.getVersion(),at:new Date().toISOString()}));const files=await autoUpdater.downloadUpdate();console.log('KSR_UPDATE_DOWNLOAD_FINISHED',JSON.stringify({version:app.getVersion(),files,at:new Date().toISOString()}));return{status:'downloading'};}catch(e){console.error('KSR_UPDATE_DOWNLOAD_ERROR',e);updateStatus('error',{message:e.message});return{status:'error',message:e.message};}});
ipcMain.handle('update:install',()=>{console.log('KSR_UPDATE_INSTALL_REQUEST',JSON.stringify({version:app.getVersion(),at:new Date().toISOString()}));autoUpdater.quitAndInstall(false,true);return{status:'installing'};});
