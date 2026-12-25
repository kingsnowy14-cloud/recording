const $=id=>document.getElementById(id);
const hotkeyTextSources=new WeakMap();
let activeHotkeyLabels={toggle:'F8',replay:'F9',show:'F10',screenshot:'F7',overlay:'F6'};
function refreshHotkeyText(){
 const defaults={F6:activeHotkeyLabels.overlay,F7:activeHotkeyLabels.screenshot,F8:activeHotkeyLabels.toggle,F9:activeHotkeyLabels.replay,F10:activeHotkeyLabels.show};
 const replace=value=>String(value).replace(/\bF(?:6|7|8|9|10)\b/g,token=>defaults[token]||token);
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 let node;
 while((node=walker.nextNode())){
  const parent=node.parentElement;
  if(!parent||parent.closest('script,style,textarea,input,select,option'))continue;
  let record=hotkeyTextSources.get(node);
  if(!record||node.nodeValue!==record.last)record={source:node.nodeValue,last:node.nodeValue};
  const next=replace(record.source);
  if(node.nodeValue!==next)node.nodeValue=next;
  record.last=next;hotkeyTextSources.set(node,record);
 }
}
function setActiveHotkeys(keys){
 activeHotkeyLabels={toggle:keys?.toggle||'F8',replay:keys?.replay||'F9',show:keys?.show||'F10',screenshot:keys?.screenshot||'F7',overlay:keys?.overlay||'F6'};
 refreshHotkeyText();
}
// Avoid rescanning the entire interface on every timer/text update; refresh only when hotkeys change.
refreshHotkeyText();

let nativeCaptureActive=false,updateReadyToInstall=false,desktopMessage='',desktopMessageUntil=0,audioMeterStream=null,audioMeterContext=null,audioMeterFrame=0,pendingMedia=[],editorFile=null,editorUrl=null,editorRotation=0,editorSegments=[];
let sourcesLoadedOnce=false,windowCaptureSourceIds=[],windowCaptureSources=[],windowCaptureActiveSourceId=null,sourcePickerSources=[],windowCaptureSwitchPendingId=null,windowSwitchPendingAt=0,windowSwitchTimer=null,windowSwitchBusy=false,mode='screen',activeAudioRecorder=false,currentCaptureIsAudio=false,stream=null,previewStream=null,previewOnly=false,recorder=null,recording=false,paused=false,watermarkImage=null,discordLinked=false,customWatermarkAllowed=false,captureOverlayText='',captureOverlayUntil=0,chunks=[],buffer=[],bufferBytes=0,startedAt=0,elapsedTimer=null,clipSeconds=30,replayOn=true,currentMime='video/webm',audioContext=null,inputStreams=[],backgroundReplayStream=null,backgroundReplayRecorder=null,backgroundReplayStarting=null,backgroundReplayStartedAt=0,replayCaptureActive=false;
let prefs={mode:'screen',mic:true,system:true,micDevice:'default',fps:30,bitrate:6500000,replay:true,replayLength:30,masterMute:false,masterVolume:100,micMuted:false,systemMuted:false,micVolume:100,systemVolume:100,audioPreset:'custom'};
let communityToken="",communityTokenExpiresAt=0,currentAdminUserId='';
let isolatedCapturePeer=null,isolatedCaptureResolve=null,isolatedCaptureReject=null,isolatedCaptureCandidates=[],isolatedCaptureStream=null;
try{communityTokenExpiresAt=Number(localStorage.getItem('ksr-community-token-expiry')||0);communityToken=communityTokenExpiresAt>Date.now()?localStorage.getItem('ksr-community-token')||"":"";if(!communityToken){localStorage.removeItem('ksr-community-token');localStorage.removeItem('ksr-community-token-expiry');}}catch{}
function loadPrefs(){try{prefs={...prefs,...JSON.parse(localStorage.getItem('ksr-preferences')||'{}')};}catch{} mode=['screen','window'].includes(prefs.mode)?prefs.mode:'screen';prefs.mode=mode;clipSeconds=Number(prefs.replayLength)||30;replayOn=prefs.replay!==false;if($('micToggle'))$('micToggle').checked=prefs.mic!==false;if($('systemToggle'))$('systemToggle').checked=prefs.system!==false;if($('clipLength'))$('clipLength').value=clipSeconds;if($('clipValue'))$('clipValue').textContent=clipSeconds+' Sek.';if($('clipInfo'))$('clipInfo').textContent=clipSeconds+' Sekunden';if($('replayToggle'))$('replayToggle').checked=replayOn;syncSettingsUI();}
function savePrefs(){const wasReplayOn=replayOn,wasMode=mode;prefs={...prefs,mode:$('prefMode').value,mic:$('prefMic').checked,system:$('prefSystem').checked,micDevice:$('prefMicDevice').value||'default',fps:Number($('prefFps').value),bitrate:Number($('prefBitrate').value),replay:$('prefReplayEnabled').checked,replayLength:Number($('prefReplayLength').value),masterMute:$('audioMasterMute').checked,masterVolume:Number($('masterVolume').value),micMuted:$('micMuted').checked,systemMuted:$('systemMuted').checked,micVolume:Number($('micVolume').value),systemVolume:Number($('systemVolume').value),audioPreset:$('audioPreset').value};localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('micToggle'))$('micToggle').checked=prefs.mic;if($('systemToggle'))$('systemToggle').checked=prefs.system;if($('micSelect'))$('micSelect').value=prefs.micDevice;$('clipLength').value=prefs.replayLength;$('clipValue').textContent=prefs.replayLength+' Sek.';$('clipInfo').textContent=prefs.replayLength+' Sekunden';$('replayToggle').checked=prefs.replay;clipSeconds=prefs.replayLength;replayOn=prefs.replay;if(wasReplayOn!==replayOn){if(replayOn)startBackgroundReplay();else stopBackgroundReplay();}if(!replayOn){buffer=[];bufferBytes=0;}mode=prefs.mode;$('replayToggle').checked=replayOn;document.querySelectorAll('.mode').forEach(b=>b.classList.toggle('selected',b.dataset.mode===mode));if(wasMode!==mode)refreshCapturePreview();}
function syncSettingsUI(){if(!$('prefMode'))return;$('prefMode').value=prefs.mode;$('quickMode').value=prefs.mode;$('quickAudio').value=['mix','mic','system','silent'].includes(prefs.audioPreset)?prefs.audioPreset:'mix';$('quickQuality').value=(prefs.fps>=60?'gaming':prefs.bitrate>=20000000?'high':prefs.bitrate<=4000000?'small':'balanced');$('quickReplay').value=prefs.replay===false?'off':'on';$('prefMic').checked=prefs.mic!==false;$('prefSystem').checked=prefs.system!==false;$('prefFps').value=String([30,60,90,120].includes(Number(prefs.fps))?prefs.fps:30);$('prefBitrate').value=String(prefs.bitrate||6500000);$('prefReplayEnabled').checked=prefs.replay!==false;$('prefReplayLength').value=String(prefs.replayLength||30);$('prefReplayValue').textContent=(prefs.replayLength||30)+' Sek.';$('audioMasterMute').checked=!!prefs.masterMute;$('masterVolume').value=String(prefs.masterVolume??100);$('masterVolumeValue').textContent=(prefs.masterVolume??100)+' %';$('micMuted').checked=!!prefs.micMuted;$('systemMuted').checked=!!prefs.systemMuted;$('micVolume').value=String(prefs.micVolume??100);$('systemVolume').value=String(prefs.systemVolume??100);$('micVolumeValue').textContent=(prefs.micVolume??100)+' %';$('systemVolumeValue').textContent=(prefs.systemVolume??100)+' %';$('audioPreset').value=prefs.audioPreset||'custom';}
const MAX_BUFFER_BYTES=300*1024*1024;
let overlayCounterVisible=true,overlayManualVisible=false;function formatElapsedHMS(seconds){seconds=Math.max(0,Math.floor(seconds));const hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),secs=seconds%60;return String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0')+':'+String(secs).padStart(2,'0');}
function desktopOverlay(){const active=recording||replayCaptureActive;const origin=recording?startedAt:backgroundReplayStartedAt;const time=active?formatElapsedHMS((Date.now()-origin)/1000):'00:00:00',message=Date.now()<desktopMessageUntil?desktopMessage:'';window.rec.overlayUpdate({recording:active,replay:!recording&&replayCaptureActive,paused,time,message,counterVisible:overlayCounterVisible,visible:active||!!message||overlayManualVisible,manual:overlayManualVisible,language:window.KSRI18n?.language||'en'});}
function toast(m,duration=5000,desktopOnly=false){const msg=window.KSRI18n?.t(String(m))||String(m);const el=$('toast');if(el){el.textContent=msg;el.classList.add('show');el.classList.toggle('hidden',desktopOnly||recording||replayCaptureActive);clearTimeout(window.__ksrToastTimer);window.__ksrToastTimer=setTimeout(()=>el.classList.remove('show'),duration);}if(desktopOnly){desktopMessage=msg;desktopMessageUntil=Date.now()+Math.min(duration,10000);captureOverlayText=msg;captureOverlayUntil=desktopMessageUntil;}else{desktopMessage='';desktopMessageUntil=0;captureOverlayText='';captureOverlayUntil=0;}desktopOverlay();if(desktopOnly)setTimeout(()=>{if(Date.now()>=desktopMessageUntil){desktopMessage='';desktopOverlay();}},Math.min(duration,10000)+100);}
window.addEventListener('error',e=>{const message=e?.message||e?.error?.message||'Unbekannter Fehler';const stack=e?.error?.stack||'';console.error('KSR renderer error: '+message+' | '+(e?.filename||'')+':'+(e?.lineno||0)+':'+(e?.colno||0)+' | '+stack);toast('App-Fehler: '+message,12000);});
window.addEventListener('unhandledrejection',e=>{const reason=e?.reason;console.error('KSR async error',reason);toast('Aktion fehlgeschlagen: '+(reason?.message||String(reason??'Unbekannter Fehler')),12000);});
window.rec.on('native-capture:preview',data=>{const image=$('nativeCapturePreview');if(!image||typeof data!=='string')return;image.src=data;image.classList.remove('hidden');$('capturePreview')?.classList.add('hidden');$('previewHint')?.classList.add('hidden');$('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);});
$('toast')?.addEventListener('click',()=> $('toast').classList.remove('show'));
function updateTimer(){const value=fmt((Date.now()-startedAt)/1000);const el=$('recordTimer');if(el){el.textContent=value;el.classList.add('hidden');}const audioTimer=$('audioRecTimer');if(audioTimer)audioTimer.textContent=value;desktopOverlay();}
function setStatus(t,a=false){$('statusText').textContent=(window.KSRI18n?.t(t)||t).toUpperCase();$('statusDot').style.background=a?'#ed5260':'#48c995'}
function fmt(s){s=Math.max(0,Math.floor(s));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
function setMode(m){if(!['screen','window'].includes(m))m='screen';mode=m;prefs.mode=m;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefMode'))$('prefMode').value=m;document.querySelectorAll('.mode').forEach(b=>b.classList.toggle('selected',b.dataset.mode===m));$('sourceTag').textContent=m==='window'?'FENSTER':'MONITOR';$('sourceHint').textContent=m==='window'?'Das ausgewählte Fenster wird direkt aufgenommen.':'Der vollständige ausgewählte Monitor wird aufgenommen.';refreshCapturePreview();}
document.querySelectorAll('.mode').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
$('quickMode').onchange=()=>{$('prefMode').value=$('quickMode').value;setMode($('quickMode').value);savePrefs();};$('quickAudio').onchange=()=>{applyAudioPreset($('quickAudio').value);$('audioPreset').value=$('quickAudio').value;savePrefs();};$('quickQuality').onchange=()=>{const q=$('quickQuality').value;$('prefFps').value=q==='gaming'?'60':'30';$('prefBitrate').value=q==='high'?'25000000':q==='gaming'?'16000000':q==='small'?'4000000':'10000000';savePrefs();toast('Aufnahme-Profil gespeichert.');};$('quickReplay').onchange=()=>{$('prefReplayEnabled').checked=$('quickReplay').value==='on';savePrefs();};
function showSettingsPanel(name){
 const target=document.querySelector('.settings-panel[data-settings-panel="'+name+'"]')?name:'capture';
 document.querySelectorAll('.settings-side-btn').forEach(b=>{const active=b.dataset.settingsTab===target;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 document.querySelectorAll('.settings-panel').forEach(p=>{const active=p.dataset.settingsPanel===target;p.classList.toggle('active',active);p.setAttribute('aria-hidden',String(!active));});
 const panels=document.querySelector('.settings-panels');if(panels)panels.scrollTop=0;
}
document.querySelectorAll('.settings-side-btn').forEach(b=>b.addEventListener('click',()=>{showSettingsPanel(b.dataset.settingsTab);if(b.dataset.settingsTab==='audio')getDevices();}));
function showMainPage(tab,button){
 if(!['home','record','audioRecorder','clips','editor','settings','admin'].includes(tab))return;
 if(tab==='admin'&&currentAdminUserId!==KSR_ADMIN_DISCORD_ID)return;
 if(tab==='admin'){$('adminPage')?.classList.remove('admin-locked');const status=$('adminAccessStatus');if(status)status.textContent='Administratorzugriff aktiv · Discord-ID bestätigt';}
 document.querySelectorAll('.nav[data-tab]').forEach(x=>{const active=x.dataset.tab===tab;x.classList.toggle('active',active);x.setAttribute('aria-current',active?'page':'false');});
 const pageTabs=['home','record','audioRecorder','clips','editor','settings','admin'];
 document.body.dataset.activePage=tab;
 document.querySelectorAll('.content .page').forEach(page=>{const active=page.id===tab+'Page';page.classList.toggle('hidden',!active);page.hidden=!active;page.style.setProperty('display',active?'block':'none','important');page.setAttribute('aria-hidden',String(!active));});
 for(const name of pageTabs){const page=$(name+'Page');if(page){const active=name===tab;page.classList.toggle('hidden',!active);page.hidden=!active;page.style.setProperty('display',active?'block':'none','important');}}
 const side=$('settingsSideNav');if(side)side.classList.toggle('hidden',tab!=='settings');
 activeAudioRecorder=tab==='audioRecorder';
 if(activeAudioRecorder){mode='audio';$('audioMicDevice').value=prefs.micDevice||'default';if(!recording)startAudioMeter();}
 else{stopAudioMeter();mode=prefs.mode||'screen';}
 if(tab==='record'&&!sourcesLoadedOnce){sourcesLoadedOnce=true;loadSources().catch(e=>{sourcesLoadedOnce=false;console.warn('Aufnahmequellen konnten nicht geladen werden',e);});}
 if(tab==='clips')renderClips();
 if(tab==='settings')showSettingsPanel(document.querySelector('.settings-side-btn.active')?.dataset.settingsTab||'capture');
 const content=document.querySelector('.content');if(content)content.scrollTop=0;
}
const sidebar=document.querySelector('aside');
// Route sidebar clicks in capture phase, preventing unrelated bubbling handlers from changing pages.
sidebar?.addEventListener('click',event=>{const nav=event.target?.closest?.('.nav[data-tab]');if(!nav||!sidebar.contains(nav))return;event.preventDefault();event.stopPropagation();showMainPage(nav.dataset.tab,nav);},true);
$('goRecordNow')?.addEventListener('click',()=>showMainPage('record')); $('goLibraryNow')?.addEventListener('click',()=>showMainPage('clips')); $('openCommunity')?.addEventListener('click',()=>window.rec.openExternal('https://ksr-videos.up.railway.app/community/'));

function updateSourcePickerSummary(){
 const label=$('sourcePickerLabel'),count=$('sourcePickerCount');
 if(mode==='window'){
  const chosen=windowCaptureSources.filter(item=>windowCaptureSourceIds.includes(item.id));
  if(label)label.textContent=chosen.length===0?'Fenster auswählen':chosen.length===1?chosen[0].name:chosen.length+' Fenster ausgewählt';
  if(count)count.textContent=chosen.length+' von 4 Fenstern ausgewählt · gemeinsam aufnehmen';
 }else{
  const chosen=sourcePickerSources.find(item=>item.id===$('sourceSelect')?.value);
  if(label)label.textContent=chosen?.name||'Bildschirm auswählen';
  if(count)count.textContent=sourcePickerSources.length+' Quellen verfügbar';
 }
}
function renderSourcePicker(items=sourcePickerSources){
 const list=$('sourcePickerList');if(!list)return;list.innerHTML='';
 const selected=new Set(mode==='window'?windowCaptureSourceIds:[$('sourceSelect')?.value||'']);
 for(const source of items){
  const row=document.createElement('label');row.className='source-picker-option';
  const input=document.createElement('input');input.type=mode==='window'?'checkbox':'radio';input.name='ksr-source-choice';input.value=source.id;input.checked=selected.has(source.id);
  const icon=document.createElement('span');icon.className='source-picker-icon';icon.textContent=source.type==='screen'?'▣':'▢';
  const title=document.createElement('span');title.className='source-picker-name';title.textContent=source.name;
  const kind=document.createElement('small');kind.textContent=source.type==='screen'?'Bildschirm':'Fenster';
  const copy=document.createElement('span');copy.className='source-picker-copy';copy.append(title,kind);
  row.append(input,icon,copy);list.append(row);
  input.addEventListener('change',async()=>{
   if(mode==='window'){
    const visibleIds=new Set(Array.from(list.querySelectorAll('input')).map(item=>item.value));
    let ids=windowCaptureSourceIds.filter(id=>!visibleIds.has(id)).concat(Array.from(list.querySelectorAll('input:checked')).map(item=>item.value));
    if(ids.length>4){input.checked=false;toast('Du kannst höchstens vier Fenster gleichzeitig auswählen.');return;}
    windowCaptureSourceIds=ids;windowCaptureActiveSourceId=ids[0]||null;
    try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(ids));}catch{}
    const select=$('sourceSelect');Array.from(select.options).forEach(option=>option.selected=ids.includes(option.value));select.value=ids[0]||'';
    updateSourcePickerSummary();
    if(ids.length)try{await window.rec.source(ids[0]);}catch{}
    await refreshCapturePreview();
   }else{
    $('sourceSelect').value=source.id;windowCaptureActiveSourceId=source.id;updateSourcePickerSummary();closeSourcePicker();await refreshCapturePreview();
   }
  });
 }
 if(!items.length){const empty=document.createElement('div');empty.className='source-picker-empty';empty.textContent='Keine passenden Quellen gefunden.';list.append(empty);}
 updateSourcePickerSummary();
}
function closeSourcePicker(){const menu=$('sourcePickerMenu'),button=$('sourcePickerToggle');menu?.classList.add('hidden');button?.setAttribute('aria-expanded','false');}
$('sourcePickerToggle')?.addEventListener('click',()=>{const menu=$('sourcePickerMenu'),button=$('sourcePickerToggle');const open=menu?.classList.contains('hidden');menu?.classList.toggle('hidden',!open);button?.setAttribute('aria-expanded',String(!!open));if(open){$('sourcePickerSearch')?.focus();}});
$('sourcePickerDone')?.addEventListener('click',closeSourcePicker);
$('sourcePickerSearch')?.addEventListener('input',()=>{const q=$('sourcePickerSearch').value.trim().toLocaleLowerCase();renderSourcePicker(sourcePickerSources.filter(item=>item.name.toLocaleLowerCase().includes(q)));});
document.addEventListener('click',event=>{if(!event.target.closest('.source-picker'))closeSourcePicker();});
async function loadSources(){
 try{
  const ss=await window.rec.sources(mode==='screen'?'screen':mode==='window'?'window':'all');
  const sel=$('sourceSelect'),previous=sel.value;
  const filtered=ss.filter(source=>(mode==='screen'?source.type==='screen':mode==='window'?source.type==='window':true)&&!(source.type==='window'&&/king\\s*snowy\\s*recording|ksr\\s*recording/i.test(source.name||'')));
  sourcePickerSources=filtered;sel.innerHTML='';
  if(!filtered.length){
   const option=document.createElement('option');option.value='';option.textContent=mode==='window'?'Keine Fenster gefunden':'Kein Bildschirm gefunden';sel.append(option);sel.disabled=true;
   windowCaptureSourceIds=[];windowCaptureSources=[];windowCaptureActiveSourceId=null;renderSourcePicker([]);
   $('sourceHint').textContent=mode==='window'?'Öffne zuerst die gewünschten Programme und aktualisiere danach die Liste.':'Es wurde kein aufnehmbarer Monitor erkannt.';return;
  }
  sel.disabled=false;sel.multiple=mode==='window';sel.size=1;
  if(mode==='window'){
   const saved=(()=>{try{return JSON.parse(localStorage.getItem('ksr-window-source-ids')||'[]')}catch{return[]}})();
   const prior=windowCaptureSourceIds.length?windowCaptureSourceIds:saved;
   const selected=prior.filter(id=>filtered.some(item=>item.id===id)).slice(0,4);
   if(!selected.length&&previous&&filtered.some(item=>item.id===previous))selected.push(previous);
   if(!selected.length)selected.push(filtered[0].id);
   for(const source of filtered){const option=document.createElement('option');option.value=source.id;option.textContent=source.name;option.selected=selected.includes(source.id);sel.append(option);}
   windowCaptureSources=filtered;windowCaptureSourceIds=selected;windowCaptureActiveSourceId=selected[0]||null;sel.value=selected[0]||'';Array.from(sel.options).forEach(option=>option.selected=selected.includes(option.value));
   try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(selected));}catch{}
   $('sourceHint').textContent='Wähle bis zu vier Fenster aus. KSR wechselt automatisch zum Fenster, das du gerade aktiv verwendest.';
  }else{
   const group=document.createElement('optgroup');group.label='Bildschirm auswählen';
   for(const source of filtered){const option=document.createElement('option');option.value=source.id;option.textContent=source.name;group.append(option);}sel.append(group);
   if(filtered.some(item=>item.id===previous))sel.value=previous;else sel.selectedIndex=0;
   windowCaptureSources=[];windowCaptureSourceIds=[];windowCaptureActiveSourceId=sel.value;
   $('sourceHint').textContent='Der ausgewählte Monitor wird in der nativen Vorschau und Aufnahme angezeigt.';
  }
  const chosen=mode==='window'?filtered.find(item=>item.id===windowCaptureActiveSourceId):filtered.find(item=>item.id===sel.value);
  if(chosen?.id)try{await window.rec.source(chosen.id);}catch{}
  $('sourceTag').textContent=mode==='window'?'FENSTER':'MONITOR';
  $('sourcePickerSearch')?.classList.toggle('hidden',filtered.length<6);
  if($('sourcePickerSearch'))$('sourcePickerSearch').value='';
  renderSourcePicker(filtered);
 }catch(error){toast(error.message);}
}
$('refreshSources').onclick=()=>refreshCapturePreview();
$('sourceSelect').onchange=async()=>{
 if(mode==='window'){windowCaptureSourceIds=Array.from($('sourceSelect').selectedOptions).map(option=>option.value).slice(0,4);windowCaptureActiveSourceId=windowCaptureSourceIds[0]||null;try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(windowCaptureSourceIds));}catch{}}
 else windowCaptureActiveSourceId=$('sourceSelect').value;
 renderSourcePicker();await refreshCapturePreview();
};
$('clipLength').oninput=e=>{clipSeconds=Number(e?.target?.value??$('clipLength').value);prefs.replayLength=clipSeconds;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefReplayLength')){$('prefReplayLength').value=clipSeconds;$('prefReplayValue').textContent=clipSeconds+' Sek.';}$('clipValue').textContent=clipSeconds+' Sek.';$('clipInfo').textContent=clipSeconds+' Sekunden';trimBuffer();};
$('replayToggle').onchange=e=>{replayOn=!!(e?.target?.checked??$('replayToggle').checked);prefs.replay=replayOn;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefReplayEnabled'))$('prefReplayEnabled').checked=replayOn;if(!replayOn){buffer=[];bufferBytes=0;stopBackgroundReplay();}else startBackgroundReplay();toast(replayOn?'Replay-Puffer aktiv':'Replay-Puffer aus');};
async function startAudioMeter(){stopAudioMeter();if(!activeAudioRecorder||recording||$('audioRecorderPage').classList.contains('hidden'))return;try{audioMeterStream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:$('audioMicDevice').value&&$('audioMicDevice').value!=='default'?{exact:$('audioMicDevice').value}:undefined,echoCancellation:true,noiseSuppression:true}});audioMeterContext=new AudioContext();await audioMeterContext.resume();const analyser=audioMeterContext.createAnalyser();analyser.fftSize=256;audioMeterContext.createMediaStreamSource(audioMeterStream).connect(analyser);const data=new Uint8Array(analyser.frequencyBinCount);const meter=$('audioLevelFill'),label=$('audioLevelText');const draw=()=>{if(!analyser||!meter)return;analyser.getByteTimeDomainData(data);let sum=0;for(const n of data){const v=(n-128)/128;sum+=v*v;}const rms=Math.sqrt(sum/data.length),level=Math.min(100,Math.round(rms*260));meter.style.width=level+'%';label.textContent=level>3?'Mikrofon empfängt Ton':'Warte auf Stimme';audioMeterFrame=requestAnimationFrame(draw);};draw();}catch(e){$('audioLevelText').textContent='Mikrofon-Test nicht verfügbar – Gerät und Windows-Berechtigung prüfen.';}}
function stopAudioMeter(){if(audioMeterFrame)cancelAnimationFrame(audioMeterFrame);audioMeterFrame=0;if(audioMeterStream){audioMeterStream.getTracks().forEach(t=>t.stop());audioMeterStream=null;}if(audioMeterContext){audioMeterContext.close().catch(()=>{});audioMeterContext=null;}const meter=$('audioLevelFill');if(meter)meter.style.width='0%';}
async function getDevices(){try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());const devices=await navigator.mediaDevices.enumerateDevices();const selects=['prefMicDevice','audioMicDevice','micSelect'].map(id=>$(id)).filter(Boolean);for(const select of selects){select.replaceChildren();const standard=document.createElement('option');standard.value='default';standard.textContent='Windows-Standardmikrofon';select.append(standard);for(const device of devices.filter(d=>d.kind==='audioinput')){const option=document.createElement('option');option.value=device.deviceId;option.textContent=device.label||'Mikrofon';select.append(option);}select.value=prefs.micDevice||'default';}}catch(error){console.warn('Mikrofone konnten nicht aufgelistet werden',error);}}
function closeIsolatedCapture(){
 try{window.rec.captureStop();}catch{}
 if(isolatedCapturePeer){try{isolatedCapturePeer.close();}catch{}}
 isolatedCapturePeer=null;isolatedCaptureResolve=null;isolatedCaptureReject=null;isolatedCaptureCandidates=[];isolatedCaptureStream=null;
}
window.rec.on('capture:signal',async message=>{
 const peer=isolatedCapturePeer;if(!peer||!message)return;
 try{
  if(message.type==='offer'){
   await peer.setRemoteDescription(new RTCSessionDescription(message.sdp));
   const queued=isolatedCaptureCandidates;isolatedCaptureCandidates=[];
   for(const candidate of queued)await peer.addIceCandidate(new RTCIceCandidate(candidate));
   const answer=await peer.createAnswer();await peer.setLocalDescription(answer);
   window.rec.captureSignal({type:'answer',sdp:{type:peer.localDescription.type,sdp:peer.localDescription.sdp}});
  }else if(message.type==='ice'&&message.candidate){
   if(!peer.remoteDescription)isolatedCaptureCandidates.push(message.candidate);
   else await peer.addIceCandidate(new RTCIceCandidate(message.candidate));
  }else if(message.type==='window-switched'){
   windowCaptureActiveSourceId=message.sourceId||windowCaptureActiveSourceId;windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;window.rec.diagnostic('window-focus-switch-confirmed',windowCaptureActiveSourceId||'');
  }else if(message.type==='error'){
   windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;
   const error=new Error(message.message||'Der separate Aufnahmeprozess ist fehlgeschlagen.');error.name=message.name||'CaptureError';
   isolatedCaptureReject?.(error);window.rec.diagnostic('isolated-capture-error',JSON.stringify({name:error.name,message:error.message}));
  }
 }catch(error){isolatedCaptureReject?.(error);window.rec.diagnostic('isolated-capture-signal-error',JSON.stringify({name:error?.name,message:error?.message}));}
});
async function getDesktopVideoStream(id,fps,withSystemAudio=false){
 const selected=await window.rec.source(id);
 const rate=Math.max(1,Math.min(30,Number(fps)||30));
 window.rec.diagnostic('desktop-capture-main-renderer-request',JSON.stringify({mode,rate,systemAudio:!!withSystemAudio}));
 const videoStream=await navigator.mediaDevices.getUserMedia({video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:selected.id,maxFrameRate:rate}},audio:false});
 if(!videoStream.getVideoTracks().length){videoStream.getTracks().forEach(track=>track.stop());throw new Error('Windows hat keinen Bildschirm-Videostream bereitgestellt.');}
 if(withSystemAudio){
  try{
   const audioStream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:selected.id}},video:false});
   audioStream.getAudioTracks().forEach(track=>videoStream.addTrack(track));
   inputStreams.push(audioStream);
   window.rec.diagnostic('desktop-system-audio-ready',String(audioStream.getAudioTracks().length));
  }catch(error){window.rec.diagnostic('desktop-system-audio-unavailable',error?.message||String(error));}
 }
 window.rec.diagnostic('desktop-capture-main-renderer-ready',JSON.stringify({video:videoStream.getVideoTracks().length,audio:videoStream.getAudioTracks().length,settings:videoStream.getVideoTracks()[0]?.getSettings?.()}));
 return videoStream;
}
async function makeCapture(reusePreviewStream=null){window.rec.diagnostic('make-capture-start',JSON.stringify({mode,source: $('sourceSelect')?.value,windowSources:windowCaptureSourceIds.length}));let capture=null;const audioInputs=[];if(mode!=='audio'){
 const selectedIds=[mode==='window'?(windowCaptureActiveSourceId||windowCaptureSourceIds[0]||$('sourceSelect').value):$('sourceSelect').value];
 if(!selectedIds.length||!selectedIds[0])throw Error('Bitte mindestens eine Aufnahmequelle wählen.');
 const sourceStreams=[];
 for(let index=0;index<selectedIds.length;index++){const id=selectedIds[index];window.rec.diagnostic('capture-source-opening',JSON.stringify({index,sourceId:id}));const wantSystemAudio=index===0&&mode==='screen'&&($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted;const sourceStream=index===0&&reusePreviewStream?reusePreviewStream:await getDesktopVideoStream(id,Number(prefs.fps)||30,wantSystemAudio);sourceStreams.push(sourceStream);inputStreams.push(sourceStream);if(wantSystemAudio&&sourceStream.getAudioTracks().length)audioInputs.push({stream:new MediaStream(sourceStream.getAudioTracks()),volume:Number(prefs.systemVolume??100)/100});window.rec.diagnostic('capture-source-opened',JSON.stringify({index,tracks:sourceStream.getTracks().map(t=>({kind:t.kind,state:t.readyState}))}));}
 if(mode==='window'&&windowCaptureSourceIds.length>1){
  const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream(sourceStreams[0].getVideoTracks());await video.play();
  const canvas=document.createElement('canvas');const firstTrack=sourceStreams[0].getVideoTracks()[0],settings=firstTrack?.getSettings?.()||{};canvas.width=Math.min(1920,settings.width||1920);canvas.height=Math.min(1080,settings.height||1080);const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});let active=true,activeStream=sourceStreams[0],switching=false;
  const drawWindow=()=>{if(!active)return;if(video.readyState>=2)ctx.drawImage(video,0,0,canvas.width,canvas.height);requestAnimationFrame(drawWindow);};drawWindow();
  window.__ksrSwitchDirectWindow=async nextId=>{if(switching||!active||!nextId||nextId===windowCaptureActiveSourceId)return;switching=true;let next=null;try{next=await getDesktopVideoStream(nextId,Number(prefs.fps)||30,false);const nextVideo=new MediaStream(next.getVideoTracks());video.srcObject=nextVideo;await video.play();const previous=activeStream;activeStream=next;previous.getTracks().forEach(track=>track.stop());}catch(error){next?.getTracks().forEach(track=>track.stop());throw error;}finally{switching=false;}};
  capture=canvas.captureStream(Math.max(1,Math.min(30,Number(prefs.fps)||30)));capture.__stopComposite=()=>{active=false;video.pause();video.srcObject=null;activeStream?.getTracks().forEach(track=>track.stop());window.__ksrSwitchDirectWindow=null;};inputStreams.push(capture);
 }else{window.__ksrSwitchDirectWindow=null;capture=sourceStreams[0];}
 if(mode!=='screen'&&($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted){let audioSourceId=selectedIds[0];if(mode==='window'){const available=await window.rec.sources();audioSourceId=available.find(s=>s.type==='screen')?.id||audioSourceId;}try{await window.rec.source(audioSourceId);const desktopAudio=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:audioSourceId}},video:false});inputStreams.push(desktopAudio);if(desktopAudio.getAudioTracks().length)audioInputs.push({stream:desktopAudio,volume:Number(prefs.systemVolume??100)/100});}catch(e){console.warn('Desktop audio capture unavailable',e);}}
}
const micEnabled=activeAudioRecorder?$('audioMicToggle').checked:(($('micToggle')?.checked??prefs.mic!==false)&&prefs.mic!==false);const selectedMic=activeAudioRecorder?$('audioMicDevice').value:($('micSelect')?.value??prefs.micDevice??'default');if(micEnabled&&(activeAudioRecorder||!prefs.micMuted)){try{const mic=await navigator.mediaDevices.getUserMedia({audio:{deviceId:selectedMic&&selectedMic!=='default'?{exact:selectedMic}:undefined,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});inputStreams.push(mic);audioInputs.push({stream:mic,volume:activeAudioRecorder?1:(prefs.micMuted?0:Number(prefs.micVolume??100)/100)});}catch(e){if(!audioInputs.length&&mode==='audio')throw Error('Mikrofon konnte nicht geöffnet werden: '+e.message);}}
if(mode==='audio'&&!audioInputs.length)throw Error('Für eine Audioaufnahme muss mindestens Mikrofon oder Desktop-Ton aktiviert sein.');
let out=new MediaStream();if(capture&&mode!=='audio')capture.getVideoTracks().forEach(t=>out.addTrack(t));
if(audioInputs.length===1&&audioInputs[0].volume===1&&!prefs.masterMute&&Number(prefs.masterVolume??100)===100){audioInputs[0].stream.getAudioTracks().forEach(t=>out.addTrack(t));}else if(audioInputs.length){audioContext=new AudioContext();await audioContext.resume();const dest=audioContext.createMediaStreamDestination();const master=audioContext.createGain();master.gain.value=prefs.masterMute?0:Number(prefs.masterVolume??100)/100;master.connect(dest);for(const item of audioInputs){const src=audioContext.createMediaStreamSource(item.stream);const gain=audioContext.createGain();gain.gain.value=item.volume;const compressor=audioContext.createDynamicsCompressor();compressor.threshold.value=-22;compressor.knee.value=18;compressor.ratio.value=3;compressor.attack.value=.008;compressor.release.value=.22;src.connect(gain);gain.connect(compressor);compressor.connect(master);}dest.stream.getAudioTracks().forEach(t=>out.addTrack(t));}

if(!out.getVideoTracks().length&&!out.getAudioTracks().length)throw Error('Keine Aufnahmequelle aktiv.');window.rec.diagnostic('capture-output-ready',JSON.stringify({video:out.getVideoTracks().length,audio:out.getAudioTracks().length}));
if(out.getVideoTracks().length && !watermarkImage){await loadWatermark();await loadCustomWatermark();}
if(out.getVideoTracks().length && watermarkImage){
 const sourceTrack=out.getVideoTracks()[0],video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([sourceTrack]);await video.play();
 // Bound the compositor to 1080p so high-resolution displays cannot starve the UI renderer.
 const sourceWidth=video.videoWidth||1920,sourceHeight=video.videoHeight||1080,scale=Math.min(1,1920/sourceWidth,1080/sourceHeight);
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sourceWidth*scale));canvas.height=Math.max(1,Math.round(sourceHeight*scale));const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});if(!ctx)throw Error('Video-Kompositor konnte nicht gestartet werden.');
 const watermarkLayer=document.createElement('canvas');watermarkLayer.width=canvas.width;watermarkLayer.height=canvas.height;const watermarkCtx=watermarkLayer.getContext('2d');
 if(watermarkCtx&&watermarkImage){const maxW=canvas.width*(watermarkIsCustom?watermarkSettings.size/100:.07*1.55),maxH=canvas.height*(watermarkIsCustom?watermarkSettings.size/100:.05*1.55),wmScale=Math.min(maxW/watermarkImage.naturalWidth,maxH/watermarkImage.naturalHeight,1),w=watermarkImage.naturalWidth*wmScale,h=watermarkImage.naturalHeight*wmScale,pad=Math.max(18,canvas.width*.02),left=watermarkIsCustom&&watermarkSettings.position.endsWith('left'),top=watermarkIsCustom&&watermarkSettings.position.startsWith('top'),wx=left?pad:canvas.width-w-pad,wy=top?pad:canvas.height-h-pad;watermarkCtx.save();watermarkCtx.globalAlpha=watermarkIsCustom?watermarkSettings.opacity/100:.42;watermarkCtx.shadowColor='rgba(0,0,0,.35)';watermarkCtx.shadowBlur=Math.max(7,canvas.width*.006);watermarkCtx.drawImage(watermarkImage,wx,wy,w,h);watermarkCtx.restore();}
 let active=true;const fps=Math.max(1,Math.min(60,Number(prefs.fps)||30));
 const scheduleDraw=()=>{if(!active)return;if(typeof video.requestVideoFrameCallback==='function')video.requestVideoFrameCallback(draw);else setTimeout(draw,1000/fps);};
 const draw=()=>{if(!active)return;if(video.readyState>=2){ctx.drawImage(video,0,0,canvas.width,canvas.height);if(watermarkImage)ctx.drawImage(watermarkLayer,0,0);}scheduleDraw();};
 draw();const composited=canvas.captureStream(fps);out.removeTrack(sourceTrack);out.addTrack(composited.getVideoTracks()[0]);inputStreams.push(composited);window.__watermarkStop=()=>{active=false;video.pause();video.srcObject=null;capture?.__stopComposite?.();};
}
return out;}

function applyAudioPreset(p){if(p==='custom')return;const mic=p==='mic'||p==='mix',sys=p==='system'||p==='mix';$('prefMic').checked=mic;$('prefSystem').checked=sys;if($('micToggle'))$('micToggle').checked=mic;if($('systemToggle'))$('systemToggle').checked=sys;prefs.mic=mic;prefs.system=sys;savePrefs();}
function trimBuffer(){const cut=Date.now()-clipSeconds*1000;while(buffer.length&&(buffer[0].time<cut||bufferBytes>MAX_BUFFER_BYTES)){bufferBytes-=buffer[0].blob.size;buffer.shift();}}
async function switchFocusedWindow(){
 if((!recording&&!previewOnly)||mode!=='window'||windowCaptureSourceIds.length<2||windowSwitchBusy)return;
 windowSwitchBusy=true;
 try{
  const title=String(await window.rec.foregroundWindow()||'').trim().toLocaleLowerCase();if(!title)return;
  const matches=windowCaptureSources.filter(source=>windowCaptureSourceIds.includes(source.id)&&source.name&&title.includes(source.name.toLocaleLowerCase()));
  const chosen=matches.sort((a,b)=>b.name.length-a.name.length)[0];
  if(!chosen||chosen.id===windowCaptureActiveSourceId)return;
  if(windowCaptureSwitchPendingId&&Date.now()-windowSwitchPendingAt<5000)return;
  windowCaptureSwitchPendingId=chosen.id;windowSwitchPendingAt=Date.now();
  if(typeof window.__ksrSwitchDirectWindow!=='function')return;
  await window.__ksrSwitchDirectWindow(chosen.id);
  windowCaptureActiveSourceId=chosen.id;windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;
  window.rec.diagnostic('window-focus-switch-confirmed',chosen.name);
 }catch(error){window.rec.diagnostic('window-focus-switch-error',error?.message||String(error));}
 finally{windowSwitchBusy=false;}
}
function makeRecorder(s,bufferChunks=false,recordingChunks=true){const hasVideo=s.getVideoTracks().length>0;let m=hasVideo?'video/webm;codecs=vp8,opus':'audio/webm;codecs=opus';if(!MediaRecorder.isTypeSupported(m))m=hasVideo?'video/webm;codecs=vp9,opus':'audio/webm';if(!MediaRecorder.isTypeSupported(m))m='video/webm';currentMime=m;const r=new MediaRecorder(s,{mimeType:m,videoBitsPerSecond:Number(prefs.bitrate)||6500000,audioBitsPerSecond:160000});r.ondataavailable=e=>{if(e.data?.size){if(recording&&recordingChunks)chunks.push(e.data);if(replayOn&&bufferChunks){buffer.push({blob:e.data,time:Date.now()});bufferBytes+=e.data.size;trimBuffer();}}};return r;}
async function persist(blob,kind,name,notice,desktopNotice=false){const bytes=new Uint8Array(await blob.arrayBuffer());const saved=await window.rec.saveMedia({kind,name,bytes});toast(notice||((kind==='screenshots'?'Screenshot':'Clip')+' automatisch gespeichert: '+saved.name),5000,desktopNotice||kind==='screenshots');await renderClips();return saved;}
async function exportPending(item){try{const bytes=new Uint8Array(await item.blob.arrayBuffer());const saved=await window.rec.saveMediaAs({kind:item.kind,name:item.name,bytes});if(saved?.canceled)return;pendingMedia=pendingMedia.filter(x=>x.id!==item.id);toast('Exportiert: '+saved.name);renderClips();}catch(e){toast('Export fehlgeschlagen: '+e.message);}}
async function startCapture(){if(recording)return;window.rec.diagnostic('record-start-click',JSON.stringify({mode,audio:activeAudioRecorder}));try{currentCaptureIsAudio=activeAudioRecorder;if(!activeAudioRecorder&&mode!=='audio'&&window.rec.platform==='win32'&&window.rec.nativeCaptureStart&&!(mode==='window'&&windowCaptureSourceIds.length>1)){if(backgroundReplayStarting)await backgroundReplayStarting.catch(()=>{});if(backgroundReplayRecorder)await stopBackgroundReplay();if(previewOnly)await stopPreview();const sourceIds=mode==='window'?windowCaptureSourceIds.slice(0,4):[$('sourceSelect').value];if(!sourceIds.length||!sourceIds[0])throw new Error('Bitte zuerst einen Bildschirm oder bis zu vier Fenster auswählen.');await window.rec.nativeCaptureStart({sourceId:sourceIds[0],sourceIds,fps:Number(prefs.fps)||30,bitrate:Number(prefs.bitrate)||12000000,watermarkDataUrl:watermarkDataForNative(),watermarkOptions:watermarkNativeOptions()});nativeCaptureActive=true;previewOnly=false;const nativeImage=$('nativeCapturePreview');if(nativeImage)nativeImage.classList.remove('hidden');$('capturePreview')?.classList.add('hidden');$('previewHint')?.classList.add('hidden');$('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);recording=true;paused=false;startedAt=Date.now();$('previewBtn').disabled=true;$('previewBtn').textContent='Vorschau läuft';$('recordBtn').textContent='■ Aufnahme stoppen';$('recordBtn').classList.add('stop');$('pauseBtn').disabled=false;$('recordLabel').textContent='Aufnahme läuft';$('recordSub').textContent='Native Windows-Aufnahme läuft';setStatus('Aufnahme läuft',true);elapsedTimer=setInterval(()=>{updateTimer();},500);updateTimer();desktopOverlay();toast('Native Aufnahme gestartet.');return;}if(!activeAudioRecorder&&backgroundReplayStarting){await backgroundReplayStarting.catch(()=>{});}if(!activeAudioRecorder&&backgroundReplayRecorder){await stopBackgroundReplay();}if(activeAudioRecorder){stopAudioMeter();mode='audio';if($('systemToggle'))$('systemToggle').checked=false;$('audioRecStatus').textContent='Mikrofon wird geöffnet …';}const reusePreview=!!(!activeAudioRecorder&&previewOnly&&previewStream&&!(($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted)&&(mode!=='window'||windowCaptureSourceIds.length<=1));if(previewOnly&&!reusePreview)await stopPreview();stream=await makeCapture(reusePreview?previewStream:null);if(reusePreview){previewOnly=false;previewStream=null;}chunks=[];recording=true;paused=false;startedAt=Date.now();window.rec.diagnostic('media-recorder-create');recorder=makeRecorder(stream,false);recorder.start(1000);if(mode==='window'&&windowCaptureSourceIds.length>1){windowCaptureActiveSourceId=windowCaptureActiveSourceId||windowCaptureSourceIds[0];clearInterval(windowSwitchTimer);windowSwitchTimer=setInterval(switchFocusedWindow,900);}window.rec.diagnostic('media-recorder-started',JSON.stringify({mime:currentMime,video:stream.getVideoTracks().length,audio:stream.getAudioTracks().length}));const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');}$('previewBtn').disabled=true;$('previewBtn').textContent='Vorschau läuft';$('recordBtn').textContent='■ Aufnahme stoppen';$('recordBtn').classList.add('stop');$('pauseBtn').disabled=false;$('recordLabel').textContent='Aufnahme läuft';if(activeAudioRecorder){$('audioRecordBtn').textContent='■ Aufnahme stoppen';$('audioRecordBtn').classList.add('stop');$('audioPauseBtn').disabled=false;$('audioRecStatus').textContent='Aufnahme läuft';$('audioRecHint').textContent='Deine Stimme wird aufgenommen.';$('audioReadyDot').classList.add('recording');}setStatus('Aufnahme läuft',true);elapsedTimer=setInterval(()=>{$('recordSub').textContent='Aufnahme läuft – Status im Bildschirm-Overlay';updateTimer();},500);updateTimer();toast(activeAudioRecorder?'Sprachaufnahme gestartet':'Aufnahme gestartet');}catch(e){if(mode==='screen')closeIsolatedCapture();window.rec.diagnostic('record-start-failed',JSON.stringify({name:e?.name,message:e?.message,stack:e?.stack}));recording=false;if(activeAudioRecorder){$('audioRecStatus').textContent='Aufnahme konnte nicht gestartet werden';$('audioRecHint').textContent=e.message;$('audioReadyDot').classList.remove('recording');}inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];stream?.getTracks().forEach(t=>t.stop());stream=null;if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__watermarkStop?.();window.__watermarkStop=null;toast(e.message);}}
async function stopCapture(desktopNotice=false){if(!recording)return;if(nativeCaptureActive){clearInterval(windowSwitchTimer);windowSwitchTimer=null;clearInterval(elapsedTimer);captureOverlayText='Aufnahme wird gespeichert';captureOverlayUntil=Date.now()+2500;desktopMessage='Aufnahme wird gespeichert';desktopMessageUntil=Date.now()+3200;desktopOverlay();$('recordBtn').disabled=true;try{const saved=await window.rec.nativeCaptureStop();nativeCaptureActive=false;recording=false;paused=false;toast('Aufnahme gespeichert: '+saved.name);await renderClips();}catch(error){nativeCaptureActive=false;recording=false;toast('Speichern fehlgeschlagen: '+error.message);}finally{$('recordBtn').disabled=false;$('recordBtn').textContent='● Aufnahme starten';$('recordBtn').classList.remove('stop');$('pauseBtn').disabled=true;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Bereit zum Aufnehmen';$('recordSub').textContent='F8 · Aufnahme starten / stoppen';$('previewBtn').disabled=false;$('previewBtn').textContent='▶ Vorschau starten';$('nativeCapturePreview')?.classList.add('hidden');if($('nativeCapturePreview'))$('nativeCapturePreview').src='';$('previewHint').classList.remove('hidden');$('capturePreviewWatermark')?.classList.add('hidden');setStatus('Bereit');updateTimer();}return;}if(!recorder)return;clearInterval(windowSwitchTimer);windowSwitchTimer=null;captureOverlayText='Aufnahme wird gespeichert';captureOverlayUntil=Date.now()+2500;desktopMessage='Aufnahme wird gespeichert';desktopMessageUntil=Date.now()+3200;desktopOverlay();clearInterval(elapsedTimer);const r=recorder;recorder=null;r.onstop=async()=>{recording=false;updateTimer();const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');$('previewHint').classList.remove('hidden');}const blob=new Blob(chunks,{type:currentMime});if(blob.size)try{await persist(blob,'clips',(currentCaptureIsAudio?'KSR-Diktieraufnahme-':'KSR-Aufnahme-')+new Date().toISOString().replace(/[:.]/g,'-')+'.webm',undefined,desktopNotice);}catch(e){toast('Speichern fehlgeschlagen: '+e.message);}chunks=[];if(stream!==backgroundReplayStream){if(mode==='screen')closeIsolatedCapture();stream?.getTracks().forEach(t=>t.stop());inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];stream=null;if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__regionDraw=null;window.__watermarkStop?.();window.__watermarkStop=null;}$('previewBtn').disabled=false;$('previewBtn').textContent='▶ Vorschau starten';$('recordBtn').textContent='● Aufnahme starten';$('recordBtn').classList.remove('stop');$('pauseBtn').disabled=true;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Bereit zum Aufnehmen';$('recordSub').textContent='F8 · Aufnahme starten / stoppen';if(!replayOn&&backgroundReplayStream)stopBackgroundReplay();if(currentCaptureIsAudio){startAudioMeter();$('audioRecordBtn').textContent='● Aufnahme starten';$('audioRecordBtn').classList.remove('stop');$('audioPauseBtn').disabled=true;$('audioPauseBtn').textContent='Ⅱ Pause';$('audioRecStatus').textContent='Bereit zum Aufnehmen';$('audioRecHint').textContent='Sprachaufnahme gespeichert. Du kannst direkt eine neue starten.';$('audioReadyDot').classList.remove('recording');}setStatus('Bereit');};r.stop();}
function togglePause(){if(!recording)return;if(nativeCaptureActive){window.rec.nativeCapturePause();paused=!paused;$('pauseBtn').textContent=paused?'▶ Weiter':'Ⅱ Pause';$('recordLabel').textContent=paused?'Aufnahme pausiert':'Aufnahme läuft';setStatus(paused?'Pausiert':'Aufnahme läuft',!paused);return;}if(!recorder)return;if(paused){recorder.resume();paused=false;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Aufnahme läuft';if(currentCaptureIsAudio){$('audioPauseBtn').textContent='Ⅱ Pause';$('audioRecStatus').textContent='Aufnahme läuft';}setStatus('Aufnahme läuft',true);}else{recorder.pause();paused=true;$('pauseBtn').textContent='▶ Weiter';$('recordLabel').textContent='Aufnahme pausiert';if(currentCaptureIsAudio){$('audioPauseBtn').textContent='▶ Weiter';$('audioRecStatus').textContent='Aufnahme pausiert';}setStatus('Pausiert');}}
async function stopPreview(){if(!previewOnly)return;previewOnly=false;clearInterval(windowSwitchTimer);windowSwitchTimer=null;if(window.rec.platform==='win32'&&mode!=='audio'&&!(mode==='window'&&windowCaptureSourceIds.length>1)){window.rec.nativeCapturePreviewStop?.();$('nativeCapturePreview')?.classList.add('hidden');if($('nativeCapturePreview'))$('nativeCapturePreview').src='';$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');$('previewBtn').textContent='▶ Vorschau starten';return;}if(mode==='screen')closeIsolatedCapture();if(previewStream){previewStream.getTracks().forEach(t=>t.stop());previewStream=null;}window.__watermarkStop?.();window.__watermarkStop=null;const v=$('capturePreview');v.pause();v.srcObject=null;v.classList.add('hidden');$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');$('previewBtn').textContent='▶ Vorschau starten';}
async function togglePreview(){if(recording)return;if(previewOnly){await stopPreview();if(replayOn&&mode!=='audio')startBackgroundReplay();return;}try{if(backgroundReplayRecorder)await stopBackgroundReplay();const sourceIds=mode==='window'?windowCaptureSourceIds.slice(0,4):[$('sourceSelect').value];if(!sourceIds.length||!sourceIds[0])throw Error('Bitte zuerst einen Monitor oder bis zu vier Fenster auswählen.');if(window.rec.platform==='win32'&&mode!=='audio'&&!(mode==='window'&&windowCaptureSourceIds.length>1)){await window.rec.nativeCapturePreviewStart({sourceId:sourceIds[0],sourceIds,watermarkDataUrl:watermarkDataForNative(),watermarkOptions:watermarkNativeOptions()});previewOnly=true;$('nativeCapturePreview')?.classList.remove('hidden');$('capturePreview')?.classList.add('hidden');$('previewHint').classList.add('hidden');$('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);$('previewBtn').textContent='■ Vorschau stoppen';return;}previewStream=mode==='window'&&windowCaptureSourceIds.length>1?await makeCapture():await getDesktopVideoStream(sourceIds[0],20);if(!previewStream.getVideoTracks().length)throw Error('Die Aufnahmequelle liefert kein Bild.');const v=$('capturePreview');v.srcObject=previewStream;v.classList.remove('hidden');$('previewHint').classList.add('hidden');await v.play();previewOnly=true;if(mode==='window'&&windowCaptureSourceIds.length>1){clearInterval(windowSwitchTimer);windowSwitchTimer=setInterval(switchFocusedWindow,900);} $('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);$('previewBtn').textContent='■ Vorschau stoppen';}catch(e){previewOnly=false;previewStream?.getTracks().forEach(t=>t.stop());previewStream=null;$('nativeCapturePreview')?.classList.add('hidden');const v=$('capturePreview');v.pause();v.srcObject=null;v.classList.add('hidden');$('previewHint').classList.remove('hidden');toast('Vorschau konnte nicht gestartet werden: '+e.message);}}
async function refreshCapturePreview(){if(recording)return;const restartPreview=previewOnly;try{await stopPreview();if(backgroundReplayStarting)await backgroundReplayStarting.catch(()=>{});if(backgroundReplayRecorder)await stopBackgroundReplay();await loadSources();if(replayOn&&mode==='screen')await startBackgroundReplay();if(restartPreview){await togglePreview();return;}const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');}$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint')?.classList.remove('hidden');}catch(e){toast(e.message||'Aufnahmequelle konnte nicht aktualisiert werden.');}}
async function startBackgroundReplay(){if(window.rec.platform==='win32'&&mode!=='audio')return;if(!replayOn||recording||activeAudioRecorder||backgroundReplayRecorder||backgroundReplayStarting||mode!=='screen')return backgroundReplayStarting;const start=(async()=>{try{replayCaptureActive=true;backgroundReplayStartedAt=Date.now();const capture=await makeCapture();if(!replayOn||recording||mode!=='screen'){capture?.getTracks().forEach(t=>t.stop());return;}backgroundReplayStream=capture;backgroundReplayRecorder=makeRecorder(backgroundReplayStream,true,false);backgroundReplayRecorder.start(1000);desktopOverlay();toast('Instant Replay ist aktiv – Clips können jetzt jederzeit mit F9 gespeichert werden.');}catch(e){replayCaptureActive=false;backgroundReplayStream=null;toast('Instant Replay konnte nicht gestartet werden: '+e.message);}finally{backgroundReplayStarting=null;}})();backgroundReplayStarting=start;return start;}
async function stopBackgroundReplay(){if(recording)return;if(backgroundReplayRecorder&&backgroundReplayRecorder.state!=='inactive'){const r=backgroundReplayRecorder;backgroundReplayRecorder=null;await new Promise(resolve=>{r.addEventListener('stop',resolve,{once:true});try{r.stop();}catch{resolve();}});}else backgroundReplayRecorder=null;backgroundReplayStream?.getTracks().forEach(t=>t.stop());backgroundReplayStream=null;inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__regionDraw=null;window.__watermarkStop?.();window.__watermarkStop=null;replayCaptureActive=false;buffer=[];bufferBytes=0;desktopOverlay();}
async function saveReplay(desktopNotice=false){if(!replayOn){toast('Instant Replay ist deaktiviert.');return;}if(!backgroundReplayRecorder&&!recording){await startBackgroundReplay();toast('Instant Replay startet. Bitte warte kurz und drücke F9 erneut.');return;}if(!buffer.length){toast('Replay-Puffer wird gefüllt. Bitte kurz warten.');return;}const recent=buffer.filter(x=>x.time>=Date.now()-clipSeconds*1000);if(!recent.length){toast('Replay-Puffer wird gefüllt. Bitte kurz warten.');return;}try{await persist(new Blob(recent.map(x=>x.blob),{type:currentMime}),'clips','KSR-Replay-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm','Instant-Replay-Clip erstellt – bereit zum Exportieren.',desktopNotice);}catch(e){toast(e.message);}}
async function screenshot(desktopNotice=false){if(window.rec.platform==='win32'&&window.rec.nativeCaptureScreenshot&&mode!=='audio'){try{const id=mode==='window'?(windowCaptureActiveSourceId||windowCaptureSourceIds[0]||$('sourceSelect').value):$('sourceSelect').value;if(!id)throw Error('Bitte einen Monitor auswählen.');const saved=await window.rec.nativeCaptureScreenshot({sourceId:id});toast('Screenshot erstellt: '+saved.name,5000,desktopNotice);await renderClips();}catch(e){toast(e.message);}return;}let s;try{const id=$('sourceSelect').value;if(!id)throw Error('Bitte einen Monitor auswählen.');s=await getDesktopVideoStream(id,1);const v=document.createElement('video');v.srcObject=s;await v.play();await new Promise(r=>setTimeout(r,250));const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Screenshot konnte nicht erstellt werden.');await persist(blob,'screenshots','KSR-Screenshot-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png','Screenshot erstellt – bereit zum Exportieren.',desktopNotice);}catch(e){toast(e.message);}finally{s?.getTracks().forEach(t=>t.stop());}}
const COMMUNITY_URL='https://ksr-videos.up.railway.app';
function videoMime(name,mime){if(mime&&['video/mp4','video/webm','video/quicktime'].includes(mime.split(';')[0]))return mime.split(';')[0];const ext=String(name).toLowerCase().split('.').pop();return ext==='mp4'?'video/mp4':ext==='mov'?'video/quicktime':ext==='webm'?'video/webm':'';}
async function shareCommunityBlob(blob,name){
 if(!communityToken||communityTokenExpiresAt<=Date.now())throw Error('Bitte verbinde dein Discord-Konto erneut in Einstellungen → Videoqualität.');
 const mime=videoMime(name,blob.type);if(!mime)throw Error('Teilen unterstützt MP4, WebM und MOV.');if(blob.size>500*1024*1024)throw Error('Das Video darf höchstens 500 MB groß sein.');
 const headers={'Authorization':'Bearer '+communityToken,'Content-Type':'application/json'};
 const title=String(name||'KSR Video').replace(/\\.[^.]+$/,'').slice(0,90)||'KSR Video';
 const response=await fetch(COMMUNITY_URL+'/api/videos/init',{method:'POST',headers,body:JSON.stringify({title,description:'',mimeType:mime,size:blob.size,language:window.KSRI18n?.language==='en'?'en':'de',category:'other',statusIntent:'ready'})});
 const init=await response.json().catch(()=>({}));if(!response.ok)throw Error(init.error||'Upload konnte nicht vorbereitet werden.');
 const upload=await fetch(COMMUNITY_URL+init.uploadUrl,{method:'PUT',headers:{'Authorization':'Bearer '+communityToken,'Content-Type':mime},body:blob});
 const result=await upload.json().catch(()=>({}));if(!upload.ok)throw Error(result.error||'Video-Upload fehlgeschlagen.');
 toast('Video wurde auf KSR Videos geteilt.');return result;
}
async function shareLibraryClip(item){try{toast('Video wird zu KSR Videos hochgeladen …',12000);const file=await window.rec.readMedia(item.path);await shareCommunityBlob(new Blob([file.bytes],{type:file.mime||videoMime(file.name||item.name,'')}),file.name||item.name); }catch(e){toast('Teilen fehlgeschlagen: '+e.message,10000);}}
async function renderClips(){const root=$('clipsList');root.innerHTML='';let items=[];try{items=await window.rec.listLibrary();}catch(e){root.textContent='Bibliothek konnte nicht geladen werden: '+e.message;return;}pendingMedia.forEach(p=>{const row=document.createElement('div');row.className='clip pending-clip';const info=document.createElement('div'),b=document.createElement('b'),sm=document.createElement('small');b.textContent='◉ '+p.name+' · Noch nicht gespeichert';sm.textContent='Nur in dieser App-Sitzung · '+(p.blob.size/1048576).toFixed(1)+' MB';info.append(b,sm);const actions=document.createElement('div');actions.className='clip-actions';const edit=document.createElement('button');edit.textContent='Im Studio öffnen';edit.onclick=()=>loadEditorBlob(p.blob,p.name);const save=document.createElement('button');save.textContent='Exportieren';save.onclick=()=>exportPending(p);if(p.kind==='clips'&&communityToken){const share=document.createElement('button');share.className='primary';share.textContent='Auf KSR Videos teilen';share.onclick=()=>shareCommunityBlob(p.blob,p.name).catch(e=>toast('Teilen fehlgeschlagen: '+e.message,10000));actions.append(share);}const discard=document.createElement('button');discard.textContent='Verwerfen';discard.onclick=()=>{pendingMedia=pendingMedia.filter(x=>x.id!==p.id);renderClips();};actions.append(edit,save,discard);row.append(info,actions);root.append(row);});if(!items.length&&!pendingMedia.length){root.innerHTML='<div class="empty">Noch keine Medien. Importiere etwas im Clip Studio oder erstelle eine Aufnahme. Gespeichert wird nur nach deinem Export.</div>';return;}items.forEach(c=>{const row=document.createElement('div');row.className='clip';const info=document.createElement('div'),b=document.createElement('b'),sm=document.createElement('small');b.textContent=(c.kind==='screenshots'?'▧ ':'▶ ')+c.name;sm.textContent=new Date(c.modified).toLocaleString(window.KSRI18n?.locale||'en-US')+' · '+(c.size/1048576).toFixed(1)+' MB';info.append(b,sm);const actions=document.createElement('div');actions.className='clip-actions';const edit=document.createElement('button');edit.textContent='Bearbeiten';edit.onclick=async()=>{try{const file=await window.rec.readMedia(c.path);loadEditorBlob(new Blob([file.bytes],{type:file.mime||''}),file.name);}catch(e){toast(e.message);}};const open=document.createElement('button');open.textContent='Öffnen';open.onclick=()=>window.rec.openMedia(c.path);const folder=document.createElement('button');folder.textContent='Ordner';folder.onclick=()=>window.rec.revealMedia(c.path);const del=document.createElement('button');del.textContent='Löschen';del.onclick=async()=>{if(confirm('Datei wirklich löschen?')){await window.rec.deleteMedia(c.path);renderClips();}};if(c.kind==='clips'&&communityToken){const share=document.createElement('button');share.className='primary';share.textContent='Auf KSR Videos teilen';share.onclick=()=>shareLibraryClip(c);actions.append(share);}actions.append(edit,open,folder,del);row.append(info,actions);root.append(row);});}

function loadEditorBlob(blob,name){editorFile={blob,name:name||'KSR-Medium',type:blob.type||''};if(editorUrl)URL.revokeObjectURL(editorUrl);editorUrl=URL.createObjectURL(blob);const video=$('editorVideo'),img=$('editorImage'),empty=$('editorEmpty'),isImage=editorFile.type.startsWith('image/')||/\\.(png|jpe?g|webp|gif|bmp)$/i.test(editorFile.name);video.pause();video.classList.add('hidden');img.classList.add('hidden');empty.classList.add('hidden');$('videoTools').classList.toggle('hidden',isImage);$('imageTools').classList.toggle('hidden',!isImage);$('editorMediaType').textContent=isImage?'BILD':'VIDEO / AUDIO';$('editorExport').disabled=false;$('editorReset').disabled=false;editorRotation=0;editorSegments=[];$('editorSpeed').value='1';video.playbackRate=1;$('editorSegments').innerHTML='<div class="editor-segments-empty">Noch keine zusätzlichen Schnitte – IN und OUT setzen und hinzufügen.</div>';$('editorTimeline').classList.toggle('hidden',isImage);if(isImage){img.src=editorUrl;img.style.filter='brightness(100%)';img.style.transform='rotate(0deg)';img.classList.remove('hidden');}else{video.src=editorUrl;video.classList.remove('hidden');video.onloadedmetadata=()=>{const d=Math.max(.1,video.duration||1);$('trimStart').max=d;$('trimEnd').max=d;$('trimStart').value=0;$('trimEnd').value=d;$('trimStartValue').textContent='0,0 s';$('trimEndValue').textContent=d.toFixed(1)+' s';$('editorSeek').max=d;$('editorSeek').value=0;$('editorPlayhead').textContent='00:00.0 / '+editorTime(d);updateEditorTimeline();};video.ontimeupdate=()=>{if(!$('editorSeek').matches(':active'))$('editorSeek').value=video.currentTime;$('editorPlayhead').textContent=editorTime(video.currentTime)+' / '+editorTime(video.duration||0);updateEditorTimeline();};video.onplay=()=>{$('editorPlay').textContent='Ⅱ Pause';};video.onpause=()=>{$('editorPlay').textContent='▶ Abspielen';};}showMainPage('editor');}
$('editorFile').onchange=e=>{const input=e?.target||$('editorFile'),f=input.files?.[0];if(f)loadEditorBlob(f,f.name);input.value='';};
$('trimStart').oninput=()=>{const a=Number($('trimStart').value),b=Number($('trimEnd').value);if(a>=b)$('trimStart').value=Math.max(0,b-.1);$('trimStartValue').textContent=Number($('trimStart').value).toFixed(1)+' s';};
$('trimEnd').oninput=()=>{const a=Number($('trimStart').value),b=Number($('trimEnd').value);if(b<=a)$('trimEnd').value=Math.min(Number($('trimEnd').max),a+.1);$('trimEndValue').textContent=Number($('trimEnd').value).toFixed(1)+' s';};
$('imageBrightness').oninput=()=>{$('imageBrightnessValue').textContent=$('imageBrightness').value+' %';$('editorImage').style.filter='brightness('+$('imageBrightness').value+'%)';};
$('imageRotate').onclick=()=>{editorRotation=(editorRotation+90)%360;$('editorImage').style.transform='rotate('+editorRotation+'deg)';};
$('editorReset').onclick=()=>{if(!editorFile)return;if(editorFile.type.startsWith('image/')){$('imageBrightness').value=100;$('imageBrightness').oninput();editorRotation=0;$('editorImage').style.transform='rotate(0deg)';}else{const v=$('editorVideo');v.pause();v.currentTime=0;$('trimStart').value=0;$('trimEnd').value=v.duration||1;$('trimStart').oninput();$('trimEnd').oninput();editorSegments=[];renderEditorSegments();updateEditorTimeline();}};
async function saveEditorExport(blob,name,kind){const bytes=new Uint8Array(await blob.arrayBuffer());const saved=await window.rec.saveMedia({bytes,name,kind});toast('In der Bibliothek gespeichert: '+saved.name);await renderClips();}

function editorTime(value){const n=Math.max(0,Number(value)||0),m=Math.floor(n/60),s=n%60;return String(m).padStart(2,'0')+':'+s.toFixed(1).padStart(4,'0');}
function updateEditorTimeline(){const v=$('editorVideo');if(!v||!Number.isFinite(v.duration))return;const d=v.duration||1,a=Number($('trimStart').value)||0,b=Number($('trimEnd').value)||d;$('editorInMarker').style.left=(a/d*100)+'%';$('editorOutMarker').style.left=(b/d*100)+'%';$('editorTrackFill').style.left=(a/d*100)+'%';$('editorTrackFill').style.width=(Math.max(0,b-a)/d*100)+'%';}
function renderEditorSegments(){const root=$('editorSegments');root.innerHTML='';if(!editorSegments.length){root.innerHTML='<div class="editor-segments-empty">Noch keine zusätzlichen Schnitte – IN und OUT setzen und hinzufügen.</div>';return;}editorSegments.forEach((seg,index)=>{const row=document.createElement('div');row.className='editor-segment';const label=document.createElement('span');label.textContent='Clip '+(index+1)+' · '+editorTime(seg.start)+' – '+editorTime(seg.end)+' · '+editorTime(seg.end-seg.start);const remove=document.createElement('button');remove.className='secondary';remove.textContent='Entfernen';remove.onclick=()=>{editorSegments.splice(index,1);renderEditorSegments();};const jump=document.createElement('button');jump.className='secondary';jump.textContent='Ansehen';jump.onclick=()=>{const v=$('editorVideo');v.currentTime=seg.start;v.play().catch(()=>{});};row.append(label,jump,remove);root.append(row);});}
$('editorSeek').oninput=()=>{const v=$('editorVideo');if(v){v.currentTime=Number($('editorSeek').value);$('editorPlayhead').textContent=editorTime(v.currentTime)+' / '+editorTime(v.duration||0);}};
$('editorPlay').onclick=()=>{const v=$('editorVideo');if(!v)return;if(v.paused)v.play().catch(e=>toast(e.message));else v.pause();};
$('editorSpeed').onchange=()=>{const v=$('editorVideo');if(v)v.playbackRate=Number($('editorSpeed').value)||1;};
$('editorSplit').onclick=()=>{const v=$('editorVideo');if(!v)return;const start=Number($('trimStart').value),end=Number($('trimEnd').value),at=v.currentTime;if(at<=start+.05||at>=end-.05){toast('Setze den Abspielkopf innerhalb des ausgewählten Bereichs.');return;}const base=editorSegments.length?[...editorSegments]:[{start,end}];const target=base.findIndex(seg=>at>seg.start+.05&&at<seg.end-.05);if(target<0){toast('Der Abspielkopf liegt in keinem aktiven Clip.');return;}const seg=base[target];base.splice(target,1,{start:seg.start,end:at},{start:at,end:seg.end});editorSegments=base;renderEditorSegments();$('trimStart').value=seg.start;$('trimEnd').value=at;$('trimStart').oninput();$('trimEnd').oninput();updateEditorTimeline();toast('Clip am Abspielkopf geteilt.');};
document.addEventListener('keydown',e=>{if(!e||$('editorPage').classList.contains('hidden')||!editorFile||editorFile.type.startsWith('image/'))return;if(e.target?.matches?.('input,textarea,select,[contenteditable=true]'))return;if(e.code==='Space'){e.preventDefault();$('editorPlay').click();}else if(e.key.toLowerCase()==='i')$('editorSetIn').click();else if(e.key.toLowerCase()==='o')$('editorSetOut').click();else if(e.key.toLowerCase()==='s')$('editorSplit').click();});
$('editorSetIn').onclick=()=>{const v=$('editorVideo');if(!v)return;$('trimStart').value=Math.min(v.currentTime,Number($('trimEnd').value)-.1);$('trimStart').oninput();updateEditorTimeline();};
$('editorSetOut').onclick=()=>{const v=$('editorVideo');if(!v)return;$('trimEnd').value=Math.max(v.currentTime,Number($('trimStart').value)+.1);$('trimEnd').oninput();updateEditorTimeline();};
$('editorAddSegment').onclick=()=>{const start=Number($('trimStart').value),end=Number($('trimEnd').value);if(!(end>start)){toast('Der OUT-Punkt muss hinter IN liegen.');return;}if(editorSegments.some(s=>start<s.end&&end>s.start)){toast('Dieser Bereich überschneidet sich mit einem vorhandenen Schnitt.');return;}editorSegments.push({start,end});editorSegments.sort((a,b)=>a.start-b.start);renderEditorSegments();toast('Schnitt zur Liste hinzugefügt.');};
$('trimStart').addEventListener('input',updateEditorTimeline);$('trimEnd').addEventListener('input',updateEditorTimeline);

$('editorExport').onclick=async()=>{if(!editorFile)return;const btn=$('editorExport');btn.disabled=true;try{if(editorFile.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp)$/i.test(editorFile.name)){const img=$('editorImage'),canvas=document.createElement('canvas'),angle=editorRotation*Math.PI/180,w=img.naturalWidth,h=img.naturalHeight,swap=editorRotation%180!==0;canvas.width=swap?h:w;canvas.height=swap?w:h;const ctx=canvas.getContext('2d');ctx.filter='brightness('+$('imageBrightness').value+'%)';ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle);ctx.drawImage(img,-w/2,-h/2,w,h);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Bildexport fehlgeschlagen.');await saveEditorExport(blob,editorFile.name.replace(/\.[^.]+$/,'')+'-KSR.png','screenshots');}else{const v=$('editorVideo');if(!v.captureStream)throw Error('Dieser Medientyp kann in dieser Version nicht direkt exportiert werden.');const segments=editorSegments.length?[...editorSegments]:[{start:Number($('trimStart').value),end:Number($('trimEnd').value)}];segments.sort((a,b)=>a.start-b.start);if(segments.some(s=>!(s.end>s.start)||s.start<0||s.end>(v.duration||0)+.1))throw Error('Bitte prüfe deine Schnittbereiche.');v.pause();const media=v.captureStream();const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')?'video/webm;codecs=vp9,opus':'video/webm';const rec=new MediaRecorder(media,{mimeType:mime});const parts=[];rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};const stopped=new Promise(resolve=>rec.onstop=resolve);const seek=async time=>{if(Math.abs(v.currentTime-time)<.04)return;await new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error('Video-Sprung fehlgeschlagen.'));},cleanup=()=>{v.removeEventListener('seeked',done);v.removeEventListener('error',fail);};v.addEventListener('seeked',done,{once:true});v.addEventListener('error',fail,{once:true});v.currentTime=time;});};const waitSegment=async end=>{await new Promise((resolve,reject)=>{let raf=0;const tick=()=>{if(v.currentTime>=end-.025||v.ended){v.pause();if(rec.state==='recording')rec.pause();resolve();return;}if(v.error){reject(Error('Video konnte nicht weiter gelesen werden.'));return;}raf=requestAnimationFrame(tick);};tick();});};try{await seek(segments[0].start);rec.start(200);for(let i=0;i<segments.length;i++){if(rec.state==='paused')rec.resume();await v.play();await waitSegment(segments[i].end);if(i<segments.length-1)await seek(segments[i+1].start);}if(rec.state!=='inactive')rec.stop();await stopped;}catch(err){if(rec.state!=='inactive')rec.stop();await stopped;throw err;}finally{v.pause();media.getTracks().forEach(t=>t.stop());}const blob=new Blob(parts,{type:mime});if(!blob.size)throw Error('Videoexport ist leer.');await saveEditorExport(blob,editorFile.name.replace(/\.[^.]+$/,'')+'-KSR-cut.webm','clips');}}catch(e){toast(e.message);}finally{btn.disabled=false;}};

document.querySelectorAll('.hotkey-row input[id^="hotkey"]').forEach(el=>{el.readOnly=true;el.title='Klicken und danach eine Taste oder eine Kombination mit Strg, Umschalt oder Alt drücken';el.addEventListener('click',()=>{el.dataset.previousKey=el.value;el.readOnly=false;el.value='Tastenkombination drücken …';el.focus();});el.addEventListener('keydown',e=>{e.preventDefault();if(['Shift','Control','Alt','Meta'].includes(e.key))return;const aliases={' ':'Space','ArrowUp':'Up','ArrowDown':'Down','ArrowLeft':'Left','ArrowRight':'Right','Escape':'Esc'};const key=aliases[e.key]||(e.key.length===1?e.key.toUpperCase():e.key);if(!/^(?:[A-Z0-9]|F(?:[1-9]|1[01])|Space|Tab|Enter|Esc|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/.test(key)){toast('Diese Taste ist nicht verfügbar. F12 ist reserviert.');return;}const modifiers=[];if(e.ctrlKey)modifiers.push('Control');if(e.altKey)modifiers.push('Alt');if(e.shiftKey)modifiers.push('Shift');if(e.metaKey)modifiers.push('Super');el.value=[...modifiers,key].join('+');el.readOnly=true;});el.addEventListener('blur',()=>{if(!el.readOnly){el.value=el.dataset.previousKey||'F8';el.readOnly=true;}});});
async function toggleRecording(){if(recording){stopCapture();return;}await startCapture();}$('recordBtn').onclick=toggleRecording;$('previewBtn').onclick=togglePreview;$('pauseBtn').onclick=togglePause;$('saveHotkeys').onclick=async()=>{const keys={toggle:$('hotkeyToggle').value.trim(),replay:$('hotkeyReplay').value.trim(),show:$('hotkeyShow').value.trim(),screenshot:$('hotkeyScreenshot').value.trim(),overlay:$('hotkeyOverlay').value.trim()};const behavior={toggle:$('hotkeyToggleMode').value,replay:$('hotkeyReplayMode').value,show:$('hotkeyShowMode').value,screenshot:$('hotkeyScreenshotMode').value,overlay:$('hotkeyOverlayMode').value};try{const saved=await window.rec.setHotkeys({keys,behavior});setActiveHotkeys(saved?.keys||keys);for(const [id,key] of [['hotkeyToggle','toggle'],['hotkeyReplay','replay'],['hotkeyShow','show'],['hotkeyScreenshot','screenshot'],['hotkeyOverlay','overlay']])if(saved?.keys?.[key])$(id).value=saved.keys[key];localHotkeyBehavior=behavior;localFallbackHotkeys=new Set([...(saved?.localOnly||[])]);const fallbackText=Object.entries(saved?.fallbacks||{}).map(([key,combo])=>key+' ist belegt – KSR verwendet '+combo.replace('CommandOrControl','Strg').replace('Control','Strg').replace('Shift','Umschalt').replaceAll('+',' + ')).join('; ');toast([saved?.failures?.length?'Nicht verfügbar: '+saved.failures.join(', '):'',fallbackText,'Hotkeys gespeichert.'].filter(Boolean).join(' '),5000,!!(saved?.failures?.length||fallbackText));}catch(e){toast(e.message);}};
let localFallbackHotkeys=new Set(),localHotkeyBehavior={},localHoldTimers=new Map();window.rec.getHotkeys().then(saved=>{const keys=saved.keys||{},behavior=saved.behavior||{};localHotkeyBehavior=behavior;setActiveHotkeys(keys);for(const [id,key] of [['hotkeyToggle','toggle'],['hotkeyReplay','replay'],['hotkeyShow','show'],['hotkeyScreenshot','screenshot'],['hotkeyOverlay','overlay']])if(keys[key])$(id).value=keys[key];for(const [id,key] of [['hotkeyToggleMode','toggle'],['hotkeyReplayMode','replay'],['hotkeyShowMode','show'],['hotkeyScreenshotMode','screenshot'],['hotkeyOverlayMode','overlay']])if(behavior[key])$(id).value=behavior[key];localFallbackHotkeys=new Set([...(saved.failures||[]),...(saved.localOnly||[])]);if(Object.keys(saved.fallbacks||{}).length)toast(Object.entries(saved.fallbacks).map(([key,combo])=>key+' ist belegt – KSR nutzt '+combo.replace('CommandOrControl','Strg').replace('Control','Strg').replace('Shift','Umschalt').replaceAll('+',' + ')).join('; '),5000,true);else if(saved.failures?.length)toast('Nicht verfügbar: '+saved.failures.join(', '),5000,true);}).catch(()=>{});
function openWatermarkCache(){return new Promise((resolve,reject)=>{const req=indexedDB.open('ksr-local-assets',1);req.onupgradeneeded=()=>req.result.createObjectStore('assets');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function readCachedWatermark(){const db=await openWatermarkCache();return new Promise((resolve,reject)=>{const tx=db.transaction('assets','readonly'),req=tx.objectStore('assets').get('central-watermark');req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);});}
async function cacheWatermark(blob){const db=await openWatermarkCache();return new Promise((resolve,reject)=>{const tx=db.transaction('assets','readwrite');tx.objectStore('assets').put(blob,'central-watermark');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
async function showWatermarkBlob(blob){if(watermarkIsCustom)return;const url=URL.createObjectURL(blob),img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});watermarkImage=img;watermarkIsCustom=false;$('watermarkPreview').src=url;$('watermarkPreview').classList.remove('hidden');const previewMark=$('capturePreviewWatermark');if(previewMark){previewMark.src=url;previewMark.classList.toggle('hidden',!previewOnly);}$('watermarkStatus').textContent='Standard-Wasserzeichen aktiv.';updateWatermarkControls();}
async function loadWatermark(force=false){try{if(!force){const cached=await readCachedWatermark();if(cached){await showWatermarkBlob(cached);return;}}$('watermarkStatus').textContent='Lade zentrales Wasserzeichen …';const response=await fetch('https://rec-studio-media-api-production.up.railway.app/api/watermark',{cache:'no-store'});if(!response.ok)throw Error('HTTP '+response.status);const blob=await response.blob();await cacheWatermark(blob);await showWatermarkBlob(blob);}catch(e){if(!watermarkImage){$('watermarkStatus').textContent='Wasserzeichen offline nicht verfügbar – bitte bei Bedarf manuell aktualisieren.';}$('watermarkPreview').classList.toggle('hidden',!watermarkImage);}}
const watermarkDefaults={opacity:70,size:18,position:'bottom-right'};
let watermarkIsCustom=false;
let watermarkSettings={...watermarkDefaults};
try{watermarkSettings={...watermarkDefaults,...JSON.parse(localStorage.getItem('ksr-watermark-settings')||'{}')};}catch{}
function saveWatermarkSettings(){watermarkSettings={opacity:Number($('watermarkOpacity')?.value??70),size:Number($('watermarkSize')?.value??18),position:$('watermarkPosition')?.value||'bottom-right'};localStorage.setItem('ksr-watermark-settings',JSON.stringify(watermarkSettings));$('watermarkOpacityValue').textContent=watermarkSettings.opacity+' %';$('watermarkSizeValue').textContent=watermarkSettings.size+' %';}
function watermarkDataForNative(){return watermarkIsCustom?localStorage.getItem('ksr-custom-watermark')||null:null;}
function watermarkNativeOptions(){return watermarkIsCustom?{...watermarkSettings}:null;}
function updateWatermarkControls(){const tuning=document.querySelector('.watermark-tuning');if(tuning)tuning.classList.toggle('hidden',!watermarkIsCustom);}
function applyWatermarkPreviewSettings(){const mark=$('capturePreviewWatermark');if(!mark||!watermarkIsCustom)return;const pos=watermarkSettings.position;mark.style.opacity=String(watermarkSettings.opacity/100);mark.style.width=watermarkSettings.size+'%';mark.style.maxWidth='none';mark.style.maxHeight='none';mark.style.left=pos.endsWith('left')?'3%':'auto';mark.style.right=pos.endsWith('right')?'3%':'auto';mark.style.top=pos.startsWith('top')?'5%':'auto';mark.style.bottom=pos.endsWith('bottom')?'5%':'auto';}
async function loadCustomWatermark(){
 try{
  const ownerAdmin=currentAdminUserId===KSR_ADMIN_DISCORD_ID;
  if(!ownerAdmin&&!customWatermarkAllowed)return false;
  let saved=localStorage.getItem('ksr-custom-watermark');
  if(!saved&&ownerAdmin){saved=localStorage.getItem('ksr-admin-watermark');if(saved){localStorage.setItem('ksr-custom-watermark',saved);localStorage.removeItem('ksr-admin-watermark');}}
  if(!saved)return false;
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=saved;});
  watermarkImage=img;watermarkIsCustom=true;$('watermarkPreview').src=saved;$('watermarkPreview').classList.remove('hidden');const previewMark=$('capturePreviewWatermark');if(previewMark){previewMark.src=saved;previewMark.classList.toggle('hidden',!previewOnly);}
  $('watermarkStatus').textContent='Eigenes Wasserzeichen aktiv – Standard-Wasserzeichen ersetzt.';updateWatermarkControls();applyWatermarkPreviewSettings();return true;
 }catch(error){console.warn('Custom watermark could not be loaded:',error);return false;}
}
for(const id of ['watermarkOpacity','watermarkSize','watermarkPosition']){const el=$(id);if(el){el.value=String(watermarkSettings[id==='watermarkOpacity'?'opacity':id==='watermarkSize'?'size':'position']);el.addEventListener('input',()=>{saveWatermarkSettings();applyWatermarkPreviewSettings();});el.addEventListener('change',()=>{saveWatermarkSettings();applyWatermarkPreviewSettings();});}}
saveWatermarkSettings();updateWatermarkControls();
loadCustomWatermark().then(loaded=>{if(!loaded)loadWatermark();});
$('watermarkRefresh').onclick=async()=>{if(await loadCustomWatermark())return;watermarkIsCustom=false;await loadWatermark(true);updateWatermarkControls();};
const KSR_ADMIN_DISCORD_ID='1493110334280564807';
$('adminRefreshLogs')?.addEventListener('click',async()=>{
 const button=$('adminRefreshLogs'),view=$('adminLogView');button.disabled=true;
 try{
  if(currentAdminUserId!==KSR_ADMIN_DISCORD_ID)throw new Error('Keine Administratorberechtigung.');
  const result=await window.rec.getAdminDiagnostics(currentAdminUserId);
  view.textContent=result?.text||'Noch keine Protokolleinträge vorhanden.';
  $('adminLogUpdated').textContent='Aktualisiert: '+new Date().toLocaleTimeString();
 }catch(error){view.textContent='Protokoll konnte nicht geladen werden: '+error.message;}
 finally{button.disabled=false;}
});
document.querySelectorAll('.nav[data-tab]').forEach(x=>{const active=x.dataset.tab===tab;x.classList.toggle('active',active);x.setAttribute('aria-current',active?'page':'false');});
 const pageTabs=['home','record','audioRecorder','clips','editor','settings','admin'];
 document.body.dataset.activePage=tab;
 document.querySelectorAll('.content .page').forEach(page=>{const active=page.id===tab+'Page';page.classList.toggle('hidden',!active);page.hidden=!active;page.style.setProperty('display',active?'block':'none','important');page.setAttribute('aria-hidden',String(!active));});
 for(const name of pageTabs){const page=$(name+'Page');if(page){const active=name===tab;page.classList.toggle('hidden',!active);page.hidden=!active;page.style.setProperty('display',active?'block':'none','important');}}
 const side=$('settingsSideNav');if(side)side.classList.toggle('hidden',tab!=='settings');
 activeAudioRecorder=tab==='audioRecorder';
 if(activeAudioRecorder){mode='audio';$('audioMicDevice').value=prefs.micDevice||'default';if(!recording)startAudioMeter();}
 else{stopAudioMeter();mode=prefs.mode||'screen';}
 if(tab==='record'&&!sourcesLoadedOnce){sourcesLoadedOnce=true;loadSources().catch(e=>{sourcesLoadedOnce=false;console.warn('Aufnahmequellen konnten nicht geladen werden',e);});}
 if(tab==='clips')renderClips();
 if(tab==='settings')showSettingsPanel(document.querySelector('.settings-side-btn.active')?.dataset.settingsTab||'capture');
 const content=document.querySelector('.content');if(content)content.scrollTop=0;
}
const sidebar=document.querySelector('aside');
// Route sidebar clicks in capture phase, preventing unrelated bubbling handlers from changing pages.
sidebar?.addEventListener('click',event=>{const nav=event.target?.closest?.('.nav[data-tab]');if(!nav||!sidebar.contains(nav))return;event.preventDefault();event.stopPropagation();showMainPage(nav.dataset.tab,nav);},true);
$('goRecordNow')?.addEventListener('click',()=>showMainPage('record')); $('goLibraryNow')?.addEventListener('click',()=>showMainPage('clips')); $('openCommunity')?.addEventListener('click',()=>window.rec.openExternal('https://ksr-videos.up.railway.app/community/'));

function updateSourcePickerSummary(){
 const label=$('sourcePickerLabel'),count=$('sourcePickerCount');
 if(mode==='window'){
  const chosen=windowCaptureSources.filter(item=>windowCaptureSourceIds.includes(item.id));
  if(label)label.textContent=chosen.length===0?'Fenster auswählen':chosen.length===1?chosen[0].name:chosen.length+' Fenster ausgewählt';
  if(count)count.textContent=chosen.length+' von 4 Fenstern ausgewählt · gemeinsam aufnehmen';
 }else{
  const chosen=sourcePickerSources.find(item=>item.id===$('sourceSelect')?.value);
  if(label)label.textContent=chosen?.name||'Bildschirm auswählen';
  if(count)count.textContent=sourcePickerSources.length+' Quellen verfügbar';
 }
}
function renderSourcePicker(items=sourcePickerSources){
 const list=$('sourcePickerList');if(!list)return;list.innerHTML='';
 const selected=new Set(mode==='window'?windowCaptureSourceIds:[$('sourceSelect')?.value||'']);
 for(const source of items){
  const row=document.createElement('label');row.className='source-picker-option';
  const input=document.createElement('input');input.type=mode==='window'?'checkbox':'radio';input.name='ksr-source-choice';input.value=source.id;input.checked=selected.has(source.id);
  const icon=document.createElement('span');icon.className='source-picker-icon';icon.textContent=source.type==='screen'?'▣':'▢';
  const title=document.createElement('span');title.className='source-picker-name';title.textContent=source.name;
  const kind=document.createElement('small');kind.textContent=source.type==='screen'?'Bildschirm':'Fenster';
  const copy=document.createElement('span');copy.className='source-picker-copy';copy.append(title,kind);
  row.append(input,icon,copy);list.append(row);
  input.addEventListener('change',async()=>{
   if(mode==='window'){
    const visibleIds=new Set(Array.from(list.querySelectorAll('input')).map(item=>item.value));
    let ids=windowCaptureSourceIds.filter(id=>!visibleIds.has(id)).concat(Array.from(list.querySelectorAll('input:checked')).map(item=>item.value));
    if(ids.length>4){input.checked=false;toast('Du kannst höchstens vier Fenster gleichzeitig auswählen.');return;}
    windowCaptureSourceIds=ids;windowCaptureActiveSourceId=ids[0]||null;
    try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(ids));}catch{}
    const select=$('sourceSelect');Array.from(select.options).forEach(option=>option.selected=ids.includes(option.value));select.value=ids[0]||'';
    updateSourcePickerSummary();
    if(ids.length)try{await window.rec.source(ids[0]);}catch{}
    await refreshCapturePreview();
   }else{
    $('sourceSelect').value=source.id;windowCaptureActiveSourceId=source.id;updateSourcePickerSummary();closeSourcePicker();await refreshCapturePreview();
   }
  });
 }
 if(!items.length){const empty=document.createElement('div');empty.className='source-picker-empty';empty.textContent='Keine passenden Quellen gefunden.';list.append(empty);}
 updateSourcePickerSummary();
}
function closeSourcePicker(){const menu=$('sourcePickerMenu'),button=$('sourcePickerToggle');menu?.classList.add('hidden');button?.setAttribute('aria-expanded','false');}
$('sourcePickerToggle')?.addEventListener('click',()=>{const menu=$('sourcePickerMenu'),button=$('sourcePickerToggle');const open=menu?.classList.contains('hidden');menu?.classList.toggle('hidden',!open);button?.setAttribute('aria-expanded',String(!!open));if(open){$('sourcePickerSearch')?.focus();}});
$('sourcePickerDone')?.addEventListener('click',closeSourcePicker);
$('sourcePickerSearch')?.addEventListener('input',()=>{const q=$('sourcePickerSearch').value.trim().toLocaleLowerCase();renderSourcePicker(sourcePickerSources.filter(item=>item.name.toLocaleLowerCase().includes(q)));});
document.addEventListener('click',event=>{if(!event.target.closest('.source-picker'))closeSourcePicker();});
async function loadSources(){
 try{
  const ss=await window.rec.sources(mode==='screen'?'screen':mode==='window'?'window':'all');
  const sel=$('sourceSelect'),previous=sel.value;
  const filtered=ss.filter(source=>(mode==='screen'?source.type==='screen':mode==='window'?source.type==='window':true)&&!(source.type==='window'&&/king\\s*snowy\\s*recording|ksr\\s*recording/i.test(source.name||'')));
  sourcePickerSources=filtered;sel.innerHTML='';
  if(!filtered.length){
   const option=document.createElement('option');option.value='';option.textContent=mode==='window'?'Keine Fenster gefunden':'Kein Bildschirm gefunden';sel.append(option);sel.disabled=true;
   windowCaptureSourceIds=[];windowCaptureSources=[];windowCaptureActiveSourceId=null;renderSourcePicker([]);
   $('sourceHint').textContent=mode==='window'?'Öffne zuerst die gewünschten Programme und aktualisiere danach die Liste.':'Es wurde kein aufnehmbarer Monitor erkannt.';return;
  }
  sel.disabled=false;sel.multiple=mode==='window';sel.size=1;
  if(mode==='window'){
   const saved=(()=>{try{return JSON.parse(localStorage.getItem('ksr-window-source-ids')||'[]')}catch{return[]}})();
   const prior=windowCaptureSourceIds.length?windowCaptureSourceIds:saved;
   const selected=prior.filter(id=>filtered.some(item=>item.id===id)).slice(0,4);
   if(!selected.length&&previous&&filtered.some(item=>item.id===previous))selected.push(previous);
   if(!selected.length)selected.push(filtered[0].id);
   for(const source of filtered){const option=document.createElement('option');option.value=source.id;option.textContent=source.name;option.selected=selected.includes(source.id);sel.append(option);}
   windowCaptureSources=filtered;windowCaptureSourceIds=selected;windowCaptureActiveSourceId=selected[0]||null;sel.value=selected[0]||'';Array.from(sel.options).forEach(option=>option.selected=selected.includes(option.value));
   try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(selected));}catch{}
   $('sourceHint').textContent='Wähle bis zu vier Fenster aus. KSR wechselt automatisch zum Fenster, das du gerade aktiv verwendest.';
  }else{
   const group=document.createElement('optgroup');group.label='Bildschirm auswählen';
   for(const source of filtered){const option=document.createElement('option');option.value=source.id;option.textContent=source.name;group.append(option);}sel.append(group);
   if(filtered.some(item=>item.id===previous))sel.value=previous;else sel.selectedIndex=0;
   windowCaptureSources=[];windowCaptureSourceIds=[];windowCaptureActiveSourceId=sel.value;
   $('sourceHint').textContent='Der ausgewählte Monitor wird in der nativen Vorschau und Aufnahme angezeigt.';
  }
  const chosen=mode==='window'?filtered.find(item=>item.id===windowCaptureActiveSourceId):filtered.find(item=>item.id===sel.value);
  if(chosen?.id)try{await window.rec.source(chosen.id);}catch{}
  $('sourceTag').textContent=mode==='window'?'FENSTER':'MONITOR';
  $('sourcePickerSearch')?.classList.toggle('hidden',filtered.length<6);
  if($('sourcePickerSearch'))$('sourcePickerSearch').value='';
  renderSourcePicker(filtered);
 }catch(error){toast(error.message);}
}
$('refreshSources').onclick=()=>refreshCapturePreview();
$('sourceSelect').onchange=async()=>{
 if(mode==='window'){windowCaptureSourceIds=Array.from($('sourceSelect').selectedOptions).map(option=>option.value).slice(0,4);windowCaptureActiveSourceId=windowCaptureSourceIds[0]||null;try{localStorage.setItem('ksr-window-source-ids',JSON.stringify(windowCaptureSourceIds));}catch{}}
 else windowCaptureActiveSourceId=$('sourceSelect').value;
 renderSourcePicker();await refreshCapturePreview();
};
$('clipLength').oninput=e=>{clipSeconds=Number(e?.target?.value??$('clipLength').value);prefs.replayLength=clipSeconds;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefReplayLength')){$('prefReplayLength').value=clipSeconds;$('prefReplayValue').textContent=clipSeconds+' Sek.';}$('clipValue').textContent=clipSeconds+' Sek.';$('clipInfo').textContent=clipSeconds+' Sekunden';trimBuffer();};
$('replayToggle').onchange=e=>{replayOn=!!(e?.target?.checked??$('replayToggle').checked);prefs.replay=replayOn;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefReplayEnabled'))$('prefReplayEnabled').checked=replayOn;if(!replayOn){buffer=[];bufferBytes=0;stopBackgroundReplay();}else startBackgroundReplay();toast(replayOn?'Replay-Puffer aktiv':'Replay-Puffer aus');};
async function startAudioMeter(){stopAudioMeter();if(!activeAudioRecorder||recording||$('audioRecorderPage').classList.contains('hidden'))return;try{audioMeterStream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:$('audioMicDevice').value&&$('audioMicDevice').value!=='default'?{exact:$('audioMicDevice').value}:undefined,echoCancellation:true,noiseSuppression:true}});audioMeterContext=new AudioContext();await audioMeterContext.resume();const analyser=audioMeterContext.createAnalyser();analyser.fftSize=256;audioMeterContext.createMediaStreamSource(audioMeterStream).connect(analyser);const data=new Uint8Array(analyser.frequencyBinCount);const meter=$('audioLevelFill'),label=$('audioLevelText');const draw=()=>{if(!analyser||!meter)return;analyser.getByteTimeDomainData(data);let sum=0;for(const n of data){const v=(n-128)/128;sum+=v*v;}const rms=Math.sqrt(sum/data.length),level=Math.min(100,Math.round(rms*260));meter.style.width=level+'%';label.textContent=level>3?'Mikrofon empfängt Ton':'Warte auf Stimme';audioMeterFrame=requestAnimationFrame(draw);};draw();}catch(e){$('audioLevelText').textContent='Mikrofon-Test nicht verfügbar – Gerät und Windows-Berechtigung prüfen.';}}
function stopAudioMeter(){if(audioMeterFrame)cancelAnimationFrame(audioMeterFrame);audioMeterFrame=0;if(audioMeterStream){audioMeterStream.getTracks().forEach(t=>t.stop());audioMeterStream=null;}if(audioMeterContext){audioMeterContext.close().catch(()=>{});audioMeterContext=null;}const meter=$('audioLevelFill');if(meter)meter.style.width='0%';}
async function getDevices(){try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());const devices=await navigator.mediaDevices.enumerateDevices();const selects=['prefMicDevice','audioMicDevice','micSelect'].map(id=>$(id)).filter(Boolean);for(const select of selects){select.replaceChildren();const standard=document.createElement('option');standard.value='default';standard.textContent='Windows-Standardmikrofon';select.append(standard);for(const device of devices.filter(d=>d.kind==='audioinput')){const option=document.createElement('option');option.value=device.deviceId;option.textContent=device.label||'Mikrofon';select.append(option);}select.value=prefs.micDevice||'default';}}catch(error){console.warn('Mikrofone konnten nicht aufgelistet werden',error);}}
function closeIsolatedCapture(){
 try{window.rec.captureStop();}catch{}
 if(isolatedCapturePeer){try{isolatedCapturePeer.close();}catch{}}
 isolatedCapturePeer=null;isolatedCaptureResolve=null;isolatedCaptureReject=null;isolatedCaptureCandidates=[];isolatedCaptureStream=null;
}
window.rec.on('capture:signal',async message=>{
 const peer=isolatedCapturePeer;if(!peer||!message)return;
 try{
  if(message.type==='offer'){
   await peer.setRemoteDescription(new RTCSessionDescription(message.sdp));
   const queued=isolatedCaptureCandidates;isolatedCaptureCandidates=[];
   for(const candidate of queued)await peer.addIceCandidate(new RTCIceCandidate(candidate));
   const answer=await peer.createAnswer();await peer.setLocalDescription(answer);
   window.rec.captureSignal({type:'answer',sdp:{type:peer.localDescription.type,sdp:peer.localDescription.sdp}});
  }else if(message.type==='ice'&&message.candidate){
   if(!peer.remoteDescription)isolatedCaptureCandidates.push(message.candidate);
   else await peer.addIceCandidate(new RTCIceCandidate(message.candidate));
  }else if(message.type==='window-switched'){
   windowCaptureActiveSourceId=message.sourceId||windowCaptureActiveSourceId;windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;window.rec.diagnostic('window-focus-switch-confirmed',windowCaptureActiveSourceId||'');
  }else if(message.type==='error'){
   windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;
   const error=new Error(message.message||'Der separate Aufnahmeprozess ist fehlgeschlagen.');error.name=message.name||'CaptureError';
   isolatedCaptureReject?.(error);window.rec.diagnostic('isolated-capture-error',JSON.stringify({name:error.name,message:error.message}));
  }
 }catch(error){isolatedCaptureReject?.(error);window.rec.diagnostic('isolated-capture-signal-error',JSON.stringify({name:error?.name,message:error?.message}));}
});
async function getDesktopVideoStream(id,fps,withSystemAudio=false){
 const selected=await window.rec.source(id);
 const rate=Math.max(1,Math.min(30,Number(fps)||30));
 window.rec.diagnostic('desktop-capture-main-renderer-request',JSON.stringify({mode,rate,systemAudio:!!withSystemAudio}));
 const videoStream=await navigator.mediaDevices.getUserMedia({video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:selected.id,maxFrameRate:rate}},audio:false});
 if(!videoStream.getVideoTracks().length){videoStream.getTracks().forEach(track=>track.stop());throw new Error('Windows hat keinen Bildschirm-Videostream bereitgestellt.');}
 if(withSystemAudio){
  try{
   const audioStream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:selected.id}},video:false});
   audioStream.getAudioTracks().forEach(track=>videoStream.addTrack(track));
   inputStreams.push(audioStream);
   window.rec.diagnostic('desktop-system-audio-ready',String(audioStream.getAudioTracks().length));
  }catch(error){window.rec.diagnostic('desktop-system-audio-unavailable',error?.message||String(error));}
 }
 window.rec.diagnostic('desktop-capture-main-renderer-ready',JSON.stringify({video:videoStream.getVideoTracks().length,audio:videoStream.getAudioTracks().length,settings:videoStream.getVideoTracks()[0]?.getSettings?.()}));
 return videoStream;
}
async function makeCapture(reusePreviewStream=null){window.rec.diagnostic('make-capture-start',JSON.stringify({mode,source: $('sourceSelect')?.value,windowSources:windowCaptureSourceIds.length}));let capture=null;const audioInputs=[];if(mode!=='audio'){
 const selectedIds=[mode==='window'?(windowCaptureActiveSourceId||windowCaptureSourceIds[0]||$('sourceSelect').value):$('sourceSelect').value];
 if(!selectedIds.length||!selectedIds[0])throw Error('Bitte mindestens eine Aufnahmequelle wählen.');
 const sourceStreams=[];
 for(let index=0;index<selectedIds.length;index++){const id=selectedIds[index];window.rec.diagnostic('capture-source-opening',JSON.stringify({index,sourceId:id}));const wantSystemAudio=index===0&&mode==='screen'&&($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted;const sourceStream=index===0&&reusePreviewStream?reusePreviewStream:await getDesktopVideoStream(id,Number(prefs.fps)||30,wantSystemAudio);sourceStreams.push(sourceStream);inputStreams.push(sourceStream);if(wantSystemAudio&&sourceStream.getAudioTracks().length)audioInputs.push({stream:new MediaStream(sourceStream.getAudioTracks()),volume:Number(prefs.systemVolume??100)/100});window.rec.diagnostic('capture-source-opened',JSON.stringify({index,tracks:sourceStream.getTracks().map(t=>({kind:t.kind,state:t.readyState}))}));}
 if(mode==='window'&&windowCaptureSourceIds.length>1){
  const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream(sourceStreams[0].getVideoTracks());await video.play();
  const canvas=document.createElement('canvas');const firstTrack=sourceStreams[0].getVideoTracks()[0],settings=firstTrack?.getSettings?.()||{};canvas.width=Math.min(1920,settings.width||1920);canvas.height=Math.min(1080,settings.height||1080);const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});let active=true,activeStream=sourceStreams[0],switching=false;
  const drawWindow=()=>{if(!active)return;if(video.readyState>=2)ctx.drawImage(video,0,0,canvas.width,canvas.height);requestAnimationFrame(drawWindow);};drawWindow();
  window.__ksrSwitchDirectWindow=async nextId=>{if(switching||!active||!nextId||nextId===windowCaptureActiveSourceId)return;switching=true;let next=null;try{next=await getDesktopVideoStream(nextId,Number(prefs.fps)||30,false);const nextVideo=new MediaStream(next.getVideoTracks());video.srcObject=nextVideo;await video.play();const previous=activeStream;activeStream=next;previous.getTracks().forEach(track=>track.stop());}catch(error){next?.getTracks().forEach(track=>track.stop());throw error;}finally{switching=false;}};
  capture=canvas.captureStream(Math.max(1,Math.min(30,Number(prefs.fps)||30)));capture.__stopComposite=()=>{active=false;video.pause();video.srcObject=null;activeStream?.getTracks().forEach(track=>track.stop());window.__ksrSwitchDirectWindow=null;};inputStreams.push(capture);
 }else{window.__ksrSwitchDirectWindow=null;capture=sourceStreams[0];}
 if(mode!=='screen'&&($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted){let audioSourceId=selectedIds[0];if(mode==='window'){const available=await window.rec.sources();audioSourceId=available.find(s=>s.type==='screen')?.id||audioSourceId;}try{await window.rec.source(audioSourceId);const desktopAudio=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:audioSourceId}},video:false});inputStreams.push(desktopAudio);if(desktopAudio.getAudioTracks().length)audioInputs.push({stream:desktopAudio,volume:Number(prefs.systemVolume??100)/100});}catch(e){console.warn('Desktop audio capture unavailable',e);}}
}
const micEnabled=activeAudioRecorder?$('audioMicToggle').checked:(($('micToggle')?.checked??prefs.mic!==false)&&prefs.mic!==false);const selectedMic=activeAudioRecorder?$('audioMicDevice').value:($('micSelect')?.value??prefs.micDevice??'default');if(micEnabled&&(activeAudioRecorder||!prefs.micMuted)){try{const mic=await navigator.mediaDevices.getUserMedia({audio:{deviceId:selectedMic&&selectedMic!=='default'?{exact:selectedMic}:undefined,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});inputStreams.push(mic);audioInputs.push({stream:mic,volume:activeAudioRecorder?1:(prefs.micMuted?0:Number(prefs.micVolume??100)/100)});}catch(e){if(!audioInputs.length&&mode==='audio')throw Error('Mikrofon konnte nicht geöffnet werden: '+e.message);}}
if(mode==='audio'&&!audioInputs.length)throw Error('Für eine Audioaufnahme muss mindestens Mikrofon oder Desktop-Ton aktiviert sein.');
let out=new MediaStream();if(capture&&mode!=='audio')capture.getVideoTracks().forEach(t=>out.addTrack(t));
if(audioInputs.length===1&&audioInputs[0].volume===1&&!prefs.masterMute&&Number(prefs.masterVolume??100)===100){audioInputs[0].stream.getAudioTracks().forEach(t=>out.addTrack(t));}else if(audioInputs.length){audioContext=new AudioContext();await audioContext.resume();const dest=audioContext.createMediaStreamDestination();const master=audioContext.createGain();master.gain.value=prefs.masterMute?0:Number(prefs.masterVolume??100)/100;master.connect(dest);for(const item of audioInputs){const src=audioContext.createMediaStreamSource(item.stream);const gain=audioContext.createGain();gain.gain.value=item.volume;const compressor=audioContext.createDynamicsCompressor();compressor.threshold.value=-22;compressor.knee.value=18;compressor.ratio.value=3;compressor.attack.value=.008;compressor.release.value=.22;src.connect(gain);gain.connect(compressor);compressor.connect(master);}dest.stream.getAudioTracks().forEach(t=>out.addTrack(t));}

if(!out.getVideoTracks().length&&!out.getAudioTracks().length)throw Error('Keine Aufnahmequelle aktiv.');window.rec.diagnostic('capture-output-ready',JSON.stringify({video:out.getVideoTracks().length,audio:out.getAudioTracks().length}));
if(out.getVideoTracks().length && !watermarkImage){await loadWatermark();await loadCustomWatermark();}
if(out.getVideoTracks().length && watermarkImage){
 const sourceTrack=out.getVideoTracks()[0],video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([sourceTrack]);await video.play();
 // Bound the compositor to 1080p so high-resolution displays cannot starve the UI renderer.
 const sourceWidth=video.videoWidth||1920,sourceHeight=video.videoHeight||1080,scale=Math.min(1,1920/sourceWidth,1080/sourceHeight);
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sourceWidth*scale));canvas.height=Math.max(1,Math.round(sourceHeight*scale));const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});if(!ctx)throw Error('Video-Kompositor konnte nicht gestartet werden.');
 const watermarkLayer=document.createElement('canvas');watermarkLayer.width=canvas.width;watermarkLayer.height=canvas.height;const watermarkCtx=watermarkLayer.getContext('2d');
 if(watermarkCtx&&watermarkImage){const maxW=canvas.width*(watermarkSettings.size/100),maxH=canvas.height*(watermarkSettings.size/100),wmScale=Math.min(maxW/watermarkImage.naturalWidth,maxH/watermarkImage.naturalHeight),w=watermarkImage.naturalWidth*wmScale,h=watermarkImage.naturalHeight*wmScale,pad=Math.max(18,canvas.width*.02),left=watermarkSettings.position.endsWith('left'),top=watermarkSettings.position.startsWith('top'),wx=left?pad:canvas.width-w-pad,wy=top?pad:canvas.height-h-pad;watermarkCtx.save();watermarkCtx.globalAlpha=watermarkSettings.opacity/100;watermarkCtx.shadowColor='rgba(0,0,0,.35)';watermarkCtx.shadowBlur=Math.max(7,canvas.width*.006);watermarkCtx.drawImage(watermarkImage,wx,wy,w,h);watermarkCtx.restore();}
 let active=true;const fps=Math.max(1,Math.min(60,Number(prefs.fps)||30));
 const scheduleDraw=()=>{if(!active)return;if(typeof video.requestVideoFrameCallback==='function')video.requestVideoFrameCallback(draw);else setTimeout(draw,1000/fps);};
 const draw=()=>{if(!active)return;if(video.readyState>=2){ctx.drawImage(video,0,0,canvas.width,canvas.height);if(watermarkImage)ctx.drawImage(watermarkLayer,0,0);}scheduleDraw();};
 draw();const composited=canvas.captureStream(fps);out.removeTrack(sourceTrack);out.addTrack(composited.getVideoTracks()[0]);inputStreams.push(composited);window.__watermarkStop=()=>{active=false;video.pause();video.srcObject=null;capture?.__stopComposite?.();};
}
return out;}

function applyAudioPreset(p){if(p==='custom')return;const mic=p==='mic'||p==='mix',sys=p==='system'||p==='mix';$('prefMic').checked=mic;$('prefSystem').checked=sys;if($('micToggle'))$('micToggle').checked=mic;if($('systemToggle'))$('systemToggle').checked=sys;prefs.mic=mic;prefs.system=sys;savePrefs();}
function trimBuffer(){const cut=Date.now()-clipSeconds*1000;while(buffer.length&&(buffer[0].time<cut||bufferBytes>MAX_BUFFER_BYTES)){bufferBytes-=buffer[0].blob.size;buffer.shift();}}
async function switchFocusedWindow(){
 if((!recording&&!previewOnly)||mode!=='window'||windowCaptureSourceIds.length<2||windowSwitchBusy)return;
 windowSwitchBusy=true;
 try{
  const title=String(await window.rec.foregroundWindow()||'').trim().toLocaleLowerCase();if(!title)return;
  const matches=windowCaptureSources.filter(source=>windowCaptureSourceIds.includes(source.id)&&source.name&&title.includes(source.name.toLocaleLowerCase()));
  const chosen=matches.sort((a,b)=>b.name.length-a.name.length)[0];
  if(!chosen||chosen.id===windowCaptureActiveSourceId)return;
  if(windowCaptureSwitchPendingId&&Date.now()-windowSwitchPendingAt<5000)return;
  windowCaptureSwitchPendingId=chosen.id;windowSwitchPendingAt=Date.now();
  if(typeof window.__ksrSwitchDirectWindow!=='function')return;
  await window.__ksrSwitchDirectWindow(chosen.id);
  windowCaptureActiveSourceId=chosen.id;windowCaptureSwitchPendingId=null;windowSwitchPendingAt=0;
  window.rec.diagnostic('window-focus-switch-confirmed',chosen.name);
 }catch(error){window.rec.diagnostic('window-focus-switch-error',error?.message||String(error));}
 finally{windowSwitchBusy=false;}
}
function makeRecorder(s,bufferChunks=false,recordingChunks=true){const hasVideo=s.getVideoTracks().length>0;let m=hasVideo?'video/webm;codecs=vp8,opus':'audio/webm;codecs=opus';if(!MediaRecorder.isTypeSupported(m))m=hasVideo?'video/webm;codecs=vp9,opus':'audio/webm';if(!MediaRecorder.isTypeSupported(m))m='video/webm';currentMime=m;const r=new MediaRecorder(s,{mimeType:m,videoBitsPerSecond:Number(prefs.bitrate)||6500000,audioBitsPerSecond:160000});r.ondataavailable=e=>{if(e.data?.size){if(recording&&recordingChunks)chunks.push(e.data);if(replayOn&&bufferChunks){buffer.push({blob:e.data,time:Date.now()});bufferBytes+=e.data.size;trimBuffer();}}};return r;}
async function persist(blob,kind,name,notice,desktopNotice=false){const bytes=new Uint8Array(await blob.arrayBuffer());const saved=await window.rec.saveMedia({kind,name,bytes});toast(notice||((kind==='screenshots'?'Screenshot':'Clip')+' automatisch gespeichert: '+saved.name),5000,desktopNotice||kind==='screenshots');await renderClips();return saved;}
async function exportPending(item){try{const bytes=new Uint8Array(await item.blob.arrayBuffer());const saved=await window.rec.saveMediaAs({kind:item.kind,name:item.name,bytes});if(saved?.canceled)return;pendingMedia=pendingMedia.filter(x=>x.id!==item.id);toast('Exportiert: '+saved.name);renderClips();}catch(e){toast('Export fehlgeschlagen: '+e.message);}}
async function startCapture(){if(recording)return;window.rec.diagnostic('record-start-click',JSON.stringify({mode,audio:activeAudioRecorder}));try{currentCaptureIsAudio=activeAudioRecorder;if(!activeAudioRecorder&&mode!=='audio'&&window.rec.platform==='win32'&&window.rec.nativeCaptureStart&&!(mode==='window'&&windowCaptureSourceIds.length>1)){if(backgroundReplayStarting)await backgroundReplayStarting.catch(()=>{});if(backgroundReplayRecorder)await stopBackgroundReplay();if(previewOnly)await stopPreview();const sourceIds=mode==='window'?windowCaptureSourceIds.slice(0,4):[$('sourceSelect').value];if(!sourceIds.length||!sourceIds[0])throw new Error('Bitte zuerst einen Bildschirm oder bis zu vier Fenster auswählen.');await window.rec.nativeCaptureStart({sourceId:sourceIds[0],sourceIds,fps:Number(prefs.fps)||30,bitrate:Number(prefs.bitrate)||12000000,watermarkDataUrl:watermarkDataForNative(),watermarkOptions:watermarkNativeOptions()});nativeCaptureActive=true;previewOnly=false;const nativeImage=$('nativeCapturePreview');if(nativeImage)nativeImage.classList.remove('hidden');$('capturePreview')?.classList.add('hidden');$('previewHint')?.classList.add('hidden');$('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);recording=true;paused=false;startedAt=Date.now();$('previewBtn').disabled=true;$('previewBtn').textContent='Vorschau läuft';$('recordBtn').textContent='■ Aufnahme stoppen';$('recordBtn').classList.add('stop');$('pauseBtn').disabled=false;$('recordLabel').textContent='Aufnahme läuft';$('recordSub').textContent='Native Windows-Aufnahme läuft';setStatus('Aufnahme läuft',true);elapsedTimer=setInterval(()=>{updateTimer();},500);updateTimer();desktopOverlay();toast('Native Aufnahme gestartet.');return;}if(!activeAudioRecorder&&backgroundReplayStarting){await backgroundReplayStarting.catch(()=>{});}if(!activeAudioRecorder&&backgroundReplayRecorder){await stopBackgroundReplay();}if(activeAudioRecorder){stopAudioMeter();mode='audio';if($('systemToggle'))$('systemToggle').checked=false;$('audioRecStatus').textContent='Mikrofon wird geöffnet …';}const reusePreview=!!(!activeAudioRecorder&&previewOnly&&previewStream&&!(($('systemToggle')?.checked??prefs.system!==false)&&!prefs.systemMuted)&&(mode!=='window'||windowCaptureSourceIds.length<=1));if(previewOnly&&!reusePreview)await stopPreview();stream=await makeCapture(reusePreview?previewStream:null);if(reusePreview){previewOnly=false;previewStream=null;}chunks=[];recording=true;paused=false;startedAt=Date.now();window.rec.diagnostic('media-recorder-create');recorder=makeRecorder(stream,false);recorder.start(1000);if(mode==='window'&&windowCaptureSourceIds.length>1){windowCaptureActiveSourceId=windowCaptureActiveSourceId||windowCaptureSourceIds[0];clearInterval(windowSwitchTimer);windowSwitchTimer=setInterval(switchFocusedWindow,900);}window.rec.diagnostic('media-recorder-started',JSON.stringify({mime:currentMime,video:stream.getVideoTracks().length,audio:stream.getAudioTracks().length}));const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');}$('previewBtn').disabled=true;$('previewBtn').textContent='Vorschau läuft';$('recordBtn').textContent='■ Aufnahme stoppen';$('recordBtn').classList.add('stop');$('pauseBtn').disabled=false;$('recordLabel').textContent='Aufnahme läuft';if(activeAudioRecorder){$('audioRecordBtn').textContent='■ Aufnahme stoppen';$('audioRecordBtn').classList.add('stop');$('audioPauseBtn').disabled=false;$('audioRecStatus').textContent='Aufnahme läuft';$('audioRecHint').textContent='Deine Stimme wird aufgenommen.';$('audioReadyDot').classList.add('recording');}setStatus('Aufnahme läuft',true);elapsedTimer=setInterval(()=>{$('recordSub').textContent='Aufnahme läuft – Status im Bildschirm-Overlay';updateTimer();},500);updateTimer();toast(activeAudioRecorder?'Sprachaufnahme gestartet':'Aufnahme gestartet');}catch(e){if(mode==='screen')closeIsolatedCapture();window.rec.diagnostic('record-start-failed',JSON.stringify({name:e?.name,message:e?.message,stack:e?.stack}));recording=false;if(activeAudioRecorder){$('audioRecStatus').textContent='Aufnahme konnte nicht gestartet werden';$('audioRecHint').textContent=e.message;$('audioReadyDot').classList.remove('recording');}inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];stream?.getTracks().forEach(t=>t.stop());stream=null;if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__watermarkStop?.();window.__watermarkStop=null;toast(e.message);}}
async function stopCapture(desktopNotice=false){if(!recording)return;if(nativeCaptureActive){clearInterval(windowSwitchTimer);windowSwitchTimer=null;clearInterval(elapsedTimer);captureOverlayText='Aufnahme wird gespeichert';captureOverlayUntil=Date.now()+2500;desktopMessage='Aufnahme wird gespeichert';desktopMessageUntil=Date.now()+3200;desktopOverlay();$('recordBtn').disabled=true;try{const saved=await window.rec.nativeCaptureStop();nativeCaptureActive=false;recording=false;paused=false;toast('Aufnahme gespeichert: '+saved.name);await renderClips();}catch(error){nativeCaptureActive=false;recording=false;toast('Speichern fehlgeschlagen: '+error.message);}finally{$('recordBtn').disabled=false;$('recordBtn').textContent='● Aufnahme starten';$('recordBtn').classList.remove('stop');$('pauseBtn').disabled=true;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Bereit zum Aufnehmen';$('recordSub').textContent='F8 · Aufnahme starten / stoppen';$('previewBtn').disabled=false;$('previewBtn').textContent='▶ Vorschau starten';$('nativeCapturePreview')?.classList.add('hidden');if($('nativeCapturePreview'))$('nativeCapturePreview').src='';$('previewHint').classList.remove('hidden');$('capturePreviewWatermark')?.classList.add('hidden');setStatus('Bereit');updateTimer();}return;}if(!recorder)return;clearInterval(windowSwitchTimer);windowSwitchTimer=null;captureOverlayText='Aufnahme wird gespeichert';captureOverlayUntil=Date.now()+2500;desktopMessage='Aufnahme wird gespeichert';desktopMessageUntil=Date.now()+3200;desktopOverlay();clearInterval(elapsedTimer);const r=recorder;recorder=null;r.onstop=async()=>{recording=false;updateTimer();const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');$('previewHint').classList.remove('hidden');}const blob=new Blob(chunks,{type:currentMime});if(blob.size)try{await persist(blob,'clips',(currentCaptureIsAudio?'KSR-Diktieraufnahme-':'KSR-Aufnahme-')+new Date().toISOString().replace(/[:.]/g,'-')+'.webm',undefined,desktopNotice);}catch(e){toast('Speichern fehlgeschlagen: '+e.message);}chunks=[];if(stream!==backgroundReplayStream){if(mode==='screen')closeIsolatedCapture();stream?.getTracks().forEach(t=>t.stop());inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];stream=null;if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__regionDraw=null;window.__watermarkStop?.();window.__watermarkStop=null;}$('previewBtn').disabled=false;$('previewBtn').textContent='▶ Vorschau starten';$('recordBtn').textContent='● Aufnahme starten';$('recordBtn').classList.remove('stop');$('pauseBtn').disabled=true;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Bereit zum Aufnehmen';$('recordSub').textContent='F8 · Aufnahme starten / stoppen';if(!replayOn&&backgroundReplayStream)stopBackgroundReplay();if(currentCaptureIsAudio){startAudioMeter();$('audioRecordBtn').textContent='● Aufnahme starten';$('audioRecordBtn').classList.remove('stop');$('audioPauseBtn').disabled=true;$('audioPauseBtn').textContent='Ⅱ Pause';$('audioRecStatus').textContent='Bereit zum Aufnehmen';$('audioRecHint').textContent='Sprachaufnahme gespeichert. Du kannst direkt eine neue starten.';$('audioReadyDot').classList.remove('recording');}setStatus('Bereit');};r.stop();}
function togglePause(){if(!recording)return;if(nativeCaptureActive){window.rec.nativeCapturePause();paused=!paused;$('pauseBtn').textContent=paused?'▶ Weiter':'Ⅱ Pause';$('recordLabel').textContent=paused?'Aufnahme pausiert':'Aufnahme läuft';setStatus(paused?'Pausiert':'Aufnahme läuft',!paused);return;}if(!recorder)return;if(paused){recorder.resume();paused=false;$('pauseBtn').textContent='Ⅱ Pause';$('recordLabel').textContent='Aufnahme läuft';if(currentCaptureIsAudio){$('audioPauseBtn').textContent='Ⅱ Pause';$('audioRecStatus').textContent='Aufnahme läuft';}setStatus('Aufnahme läuft',true);}else{recorder.pause();paused=true;$('pauseBtn').textContent='▶ Weiter';$('recordLabel').textContent='Aufnahme pausiert';if(currentCaptureIsAudio){$('audioPauseBtn').textContent='▶ Weiter';$('audioRecStatus').textContent='Aufnahme pausiert';}setStatus('Pausiert');}}
async function stopPreview(){if(!previewOnly)return;previewOnly=false;clearInterval(windowSwitchTimer);windowSwitchTimer=null;if(window.rec.platform==='win32'&&mode!=='audio'&&!(mode==='window'&&windowCaptureSourceIds.length>1)){window.rec.nativeCapturePreviewStop?.();$('nativeCapturePreview')?.classList.add('hidden');if($('nativeCapturePreview'))$('nativeCapturePreview').src='';$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');$('previewBtn').textContent='▶ Vorschau starten';return;}if(mode==='screen')closeIsolatedCapture();if(previewStream){previewStream.getTracks().forEach(t=>t.stop());previewStream=null;}window.__watermarkStop?.();window.__watermarkStop=null;const v=$('capturePreview');v.pause();v.srcObject=null;v.classList.add('hidden');$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint').classList.remove('hidden');$('previewBtn').textContent='▶ Vorschau starten';}
async function togglePreview(){if(recording)return;if(previewOnly){await stopPreview();if(replayOn&&mode!=='audio')startBackgroundReplay();return;}try{if(backgroundReplayRecorder)await stopBackgroundReplay();const sourceIds=mode==='window'?windowCaptureSourceIds.slice(0,4):[$('sourceSelect').value];if(!sourceIds.length||!sourceIds[0])throw Error('Bitte zuerst einen Monitor oder bis zu vier Fenster auswählen.');if(window.rec.platform==='win32'&&mode!=='audio'&&!(mode==='window'&&windowCaptureSourceIds.length>1)){await window.rec.nativeCapturePreviewStart({sourceId:sourceIds[0],sourceIds,watermarkDataUrl:watermarkDataForNative(),watermarkOptions:watermarkNativeOptions()});previewOnly=true;$('nativeCapturePreview')?.classList.remove('hidden');$('capturePreview')?.classList.add('hidden');$('previewHint').classList.add('hidden');$('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);$('previewBtn').textContent='■ Vorschau stoppen';return;}previewStream=mode==='window'&&windowCaptureSourceIds.length>1?await makeCapture():await getDesktopVideoStream(sourceIds[0],20);if(!previewStream.getVideoTracks().length)throw Error('Die Aufnahmequelle liefert kein Bild.');const v=$('capturePreview');v.srcObject=previewStream;v.classList.remove('hidden');$('previewHint').classList.add('hidden');await v.play();previewOnly=true;if(mode==='window'&&windowCaptureSourceIds.length>1){clearInterval(windowSwitchTimer);windowSwitchTimer=setInterval(switchFocusedWindow,900);} $('capturePreviewWatermark')?.classList.toggle('hidden',!watermarkImage);$('previewBtn').textContent='■ Vorschau stoppen';}catch(e){previewOnly=false;previewStream?.getTracks().forEach(t=>t.stop());previewStream=null;$('nativeCapturePreview')?.classList.add('hidden');const v=$('capturePreview');v.pause();v.srcObject=null;v.classList.add('hidden');$('previewHint').classList.remove('hidden');toast('Vorschau konnte nicht gestartet werden: '+e.message);}}
async function refreshCapturePreview(){if(recording)return;const restartPreview=previewOnly;try{await stopPreview();if(backgroundReplayStarting)await backgroundReplayStarting.catch(()=>{});if(backgroundReplayRecorder)await stopBackgroundReplay();await loadSources();if(replayOn&&mode==='screen')await startBackgroundReplay();if(restartPreview){await togglePreview();return;}const preview=$('capturePreview');if(preview){preview.pause();preview.srcObject=null;preview.classList.add('hidden');}$('capturePreviewWatermark')?.classList.add('hidden');$('previewHint')?.classList.remove('hidden');}catch(e){toast(e.message||'Aufnahmequelle konnte nicht aktualisiert werden.');}}
async function startBackgroundReplay(){if(window.rec.platform==='win32'&&mode!=='audio')return;if(!replayOn||recording||activeAudioRecorder||backgroundReplayRecorder||backgroundReplayStarting||mode!=='screen')return backgroundReplayStarting;const start=(async()=>{try{replayCaptureActive=true;backgroundReplayStartedAt=Date.now();const capture=await makeCapture();if(!replayOn||recording||mode!=='screen'){capture?.getTracks().forEach(t=>t.stop());return;}backgroundReplayStream=capture;backgroundReplayRecorder=makeRecorder(backgroundReplayStream,true,false);backgroundReplayRecorder.start(1000);desktopOverlay();toast('Instant Replay ist aktiv – Clips können jetzt jederzeit mit F9 gespeichert werden.');}catch(e){replayCaptureActive=false;backgroundReplayStream=null;toast('Instant Replay konnte nicht gestartet werden: '+e.message);}finally{backgroundReplayStarting=null;}})();backgroundReplayStarting=start;return start;}
async function stopBackgroundReplay(){if(recording)return;if(backgroundReplayRecorder&&backgroundReplayRecorder.state!=='inactive'){const r=backgroundReplayRecorder;backgroundReplayRecorder=null;await new Promise(resolve=>{r.addEventListener('stop',resolve,{once:true});try{r.stop();}catch{resolve();}});}else backgroundReplayRecorder=null;backgroundReplayStream?.getTracks().forEach(t=>t.stop());backgroundReplayStream=null;inputStreams.forEach(s=>s.getTracks().forEach(t=>t.stop()));inputStreams=[];if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}window.__regionDraw=null;window.__watermarkStop?.();window.__watermarkStop=null;replayCaptureActive=false;buffer=[];bufferBytes=0;desktopOverlay();}
async function saveReplay(desktopNotice=false){if(!replayOn){toast('Instant Replay ist deaktiviert.');return;}if(!backgroundReplayRecorder&&!recording){await startBackgroundReplay();toast('Instant Replay startet. Bitte warte kurz und drücke F9 erneut.');return;}if(!buffer.length){toast('Replay-Puffer wird gefüllt. Bitte kurz warten.');return;}const recent=buffer.filter(x=>x.time>=Date.now()-clipSeconds*1000);if(!recent.length){toast('Replay-Puffer wird gefüllt. Bitte kurz warten.');return;}try{await persist(new Blob(recent.map(x=>x.blob),{type:currentMime}),'clips','KSR-Replay-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm','Instant-Replay-Clip erstellt – bereit zum Exportieren.',desktopNotice);}catch(e){toast(e.message);}}
async function screenshot(desktopNotice=false){if(window.rec.platform==='win32'&&window.rec.nativeCaptureScreenshot&&mode!=='audio'){try{const id=mode==='window'?(windowCaptureActiveSourceId||windowCaptureSourceIds[0]||$('sourceSelect').value):$('sourceSelect').value;if(!id)throw Error('Bitte einen Monitor auswählen.');const saved=await window.rec.nativeCaptureScreenshot({sourceId:id});toast('Screenshot erstellt: '+saved.name,5000,desktopNotice);await renderClips();}catch(e){toast(e.message);}return;}let s;try{const id=$('sourceSelect').value;if(!id)throw Error('Bitte einen Monitor auswählen.');s=await getDesktopVideoStream(id,1);const v=document.createElement('video');v.srcObject=s;await v.play();await new Promise(r=>setTimeout(r,250));const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Screenshot konnte nicht erstellt werden.');await persist(blob,'screenshots','KSR-Screenshot-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png','Screenshot erstellt – bereit zum Exportieren.',desktopNotice);}catch(e){toast(e.message);}finally{s?.getTracks().forEach(t=>t.stop());}}
const COMMUNITY_URL='https://ksr-videos.up.railway.app';
function videoMime(name,mime){if(mime&&['video/mp4','video/webm','video/quicktime'].includes(mime.split(';')[0]))return mime.split(';')[0];const ext=String(name).toLowerCase().split('.').pop();return ext==='mp4'?'video/mp4':ext==='mov'?'video/quicktime':ext==='webm'?'video/webm':'';}
async function shareCommunityBlob(blob,name){
 if(!communityToken||communityTokenExpiresAt<=Date.now())throw Error('Bitte verbinde dein Discord-Konto erneut in Einstellungen → Videoqualität.');
 const mime=videoMime(name,blob.type);if(!mime)throw Error('Teilen unterstützt MP4, WebM und MOV.');if(blob.size>500*1024*1024)throw Error('Das Video darf höchstens 500 MB groß sein.');
 const headers={'Authorization':'Bearer '+communityToken,'Content-Type':'application/json'};
 const title=String(name||'KSR Video').replace(/\\.[^.]+$/,'').slice(0,90)||'KSR Video';
 const response=await fetch(COMMUNITY_URL+'/api/videos/init',{method:'POST',headers,body:JSON.stringify({title,description:'',mimeType:mime,size:blob.size,language:window.KSRI18n?.language==='en'?'en':'de',category:'other',statusIntent:'ready'})});
 const init=await response.json().catch(()=>({}));if(!response.ok)throw Error(init.error||'Upload konnte nicht vorbereitet werden.');
 const upload=await fetch(COMMUNITY_URL+init.uploadUrl,{method:'PUT',headers:{'Authorization':'Bearer '+communityToken,'Content-Type':mime},body:blob});
 const result=await upload.json().catch(()=>({}));if(!upload.ok)throw Error(result.error||'Video-Upload fehlgeschlagen.');
 toast('Video wurde auf KSR Videos geteilt.');return result;
}
async function shareLibraryClip(item){try{toast('Video wird zu KSR Videos hochgeladen …',12000);const file=await window.rec.readMedia(item.path);await shareCommunityBlob(new Blob([file.bytes],{type:file.mime||videoMime(file.name||item.name,'')}),file.name||item.name); }catch(e){toast('Teilen fehlgeschlagen: '+e.message,10000);}}
async function renderClips(){const root=$('clipsList');root.innerHTML='';let items=[];try{items=await window.rec.listLibrary();}catch(e){root.textContent='Bibliothek konnte nicht geladen werden: '+e.message;return;}pendingMedia.forEach(p=>{const row=document.createElement('div');row.className='clip pending-clip';const info=document.createElement('div'),b=document.createElement('b'),sm=document.createElement('small');b.textContent='◉ '+p.name+' · Noch nicht gespeichert';sm.textContent='Nur in dieser App-Sitzung · '+(p.blob.size/1048576).toFixed(1)+' MB';info.append(b,sm);const actions=document.createElement('div');actions.className='clip-actions';const edit=document.createElement('button');edit.textContent='Im Studio öffnen';edit.onclick=()=>loadEditorBlob(p.blob,p.name);const save=document.createElement('button');save.textContent='Exportieren';save.onclick=()=>exportPending(p);if(p.kind==='clips'&&communityToken){const share=document.createElement('button');share.className='primary';share.textContent='Auf KSR Videos teilen';share.onclick=()=>shareCommunityBlob(p.blob,p.name).catch(e=>toast('Teilen fehlgeschlagen: '+e.message,10000));actions.append(share);}const discard=document.createElement('button');discard.textContent='Verwerfen';discard.onclick=()=>{pendingMedia=pendingMedia.filter(x=>x.id!==p.id);renderClips();};actions.append(edit,save,discard);row.append(info,actions);root.append(row);});if(!items.length&&!pendingMedia.length){root.innerHTML='<div class="empty">Noch keine Medien. Importiere etwas im Clip Studio oder erstelle eine Aufnahme. Gespeichert wird nur nach deinem Export.</div>';return;}items.forEach(c=>{const row=document.createElement('div');row.className='clip';const info=document.createElement('div'),b=document.createElement('b'),sm=document.createElement('small');b.textContent=(c.kind==='screenshots'?'▧ ':'▶ ')+c.name;sm.textContent=new Date(c.modified).toLocaleString(window.KSRI18n?.locale||'en-US')+' · '+(c.size/1048576).toFixed(1)+' MB';info.append(b,sm);const actions=document.createElement('div');actions.className='clip-actions';const edit=document.createElement('button');edit.textContent='Bearbeiten';edit.onclick=async()=>{try{const file=await window.rec.readMedia(c.path);loadEditorBlob(new Blob([file.bytes],{type:file.mime||''}),file.name);}catch(e){toast(e.message);}};const open=document.createElement('button');open.textContent='Öffnen';open.onclick=()=>window.rec.openMedia(c.path);const folder=document.createElement('button');folder.textContent='Ordner';folder.onclick=()=>window.rec.revealMedia(c.path);const del=document.createElement('button');del.textContent='Löschen';del.onclick=async()=>{if(confirm('Datei wirklich löschen?')){await window.rec.deleteMedia(c.path);renderClips();}};if(c.kind==='clips'&&communityToken){const share=document.createElement('button');share.className='primary';share.textContent='Auf KSR Videos teilen';share.onclick=()=>shareLibraryClip(c);actions.append(share);}actions.append(edit,open,folder,del);row.append(info,actions);root.append(row);});}

function loadEditorBlob(blob,name){editorFile={blob,name:name||'KSR-Medium',type:blob.type||''};if(editorUrl)URL.revokeObjectURL(editorUrl);editorUrl=URL.createObjectURL(blob);const video=$('editorVideo'),img=$('editorImage'),empty=$('editorEmpty'),isImage=editorFile.type.startsWith('image/')||/\\.(png|jpe?g|webp|gif|bmp)$/i.test(editorFile.name);video.pause();video.classList.add('hidden');img.classList.add('hidden');empty.classList.add('hidden');$('videoTools').classList.toggle('hidden',isImage);$('imageTools').classList.toggle('hidden',!isImage);$('editorMediaType').textContent=isImage?'BILD':'VIDEO / AUDIO';$('editorExport').disabled=false;$('editorReset').disabled=false;editorRotation=0;editorSegments=[];$('editorSpeed').value='1';video.playbackRate=1;$('editorSegments').innerHTML='<div class="editor-segments-empty">Noch keine zusätzlichen Schnitte – IN und OUT setzen und hinzufügen.</div>';$('editorTimeline').classList.toggle('hidden',isImage);if(isImage){img.src=editorUrl;img.style.filter='brightness(100%)';img.style.transform='rotate(0deg)';img.classList.remove('hidden');}else{video.src=editorUrl;video.classList.remove('hidden');video.onloadedmetadata=()=>{const d=Math.max(.1,video.duration||1);$('trimStart').max=d;$('trimEnd').max=d;$('trimStart').value=0;$('trimEnd').value=d;$('trimStartValue').textContent='0,0 s';$('trimEndValue').textContent=d.toFixed(1)+' s';$('editorSeek').max=d;$('editorSeek').value=0;$('editorPlayhead').textContent='00:00.0 / '+editorTime(d);updateEditorTimeline();};video.ontimeupdate=()=>{if(!$('editorSeek').matches(':active'))$('editorSeek').value=video.currentTime;$('editorPlayhead').textContent=editorTime(video.currentTime)+' / '+editorTime(video.duration||0);updateEditorTimeline();};video.onplay=()=>{$('editorPlay').textContent='Ⅱ Pause';};video.onpause=()=>{$('editorPlay').textContent='▶ Abspielen';};}showMainPage('editor');}
$('editorFile').onchange=e=>{const input=e?.target||$('editorFile'),f=input.files?.[0];if(f)loadEditorBlob(f,f.name);input.value='';};
$('trimStart').oninput=()=>{const a=Number($('trimStart').value),b=Number($('trimEnd').value);if(a>=b)$('trimStart').value=Math.max(0,b-.1);$('trimStartValue').textContent=Number($('trimStart').value).toFixed(1)+' s';};
$('trimEnd').oninput=()=>{const a=Number($('trimStart').value),b=Number($('trimEnd').value);if(b<=a)$('trimEnd').value=Math.min(Number($('trimEnd').max),a+.1);$('trimEndValue').textContent=Number($('trimEnd').value).toFixed(1)+' s';};
$('imageBrightness').oninput=()=>{$('imageBrightnessValue').textContent=$('imageBrightness').value+' %';$('editorImage').style.filter='brightness('+$('imageBrightness').value+'%)';};
$('imageRotate').onclick=()=>{editorRotation=(editorRotation+90)%360;$('editorImage').style.transform='rotate('+editorRotation+'deg)';};
$('editorReset').onclick=()=>{if(!editorFile)return;if(editorFile.type.startsWith('image/')){$('imageBrightness').value=100;$('imageBrightness').oninput();editorRotation=0;$('editorImage').style.transform='rotate(0deg)';}else{const v=$('editorVideo');v.pause();v.currentTime=0;$('trimStart').value=0;$('trimEnd').value=v.duration||1;$('trimStart').oninput();$('trimEnd').oninput();editorSegments=[];renderEditorSegments();updateEditorTimeline();}};
async function saveEditorExport(blob,name,kind){const bytes=new Uint8Array(await blob.arrayBuffer());const saved=await window.rec.saveMedia({bytes,name,kind});toast('In der Bibliothek gespeichert: '+saved.name);await renderClips();}

function editorTime(value){const n=Math.max(0,Number(value)||0),m=Math.floor(n/60),s=n%60;return String(m).padStart(2,'0')+':'+s.toFixed(1).padStart(4,'0');}
function updateEditorTimeline(){const v=$('editorVideo');if(!v||!Number.isFinite(v.duration))return;const d=v.duration||1,a=Number($('trimStart').value)||0,b=Number($('trimEnd').value)||d;$('editorInMarker').style.left=(a/d*100)+'%';$('editorOutMarker').style.left=(b/d*100)+'%';$('editorTrackFill').style.left=(a/d*100)+'%';$('editorTrackFill').style.width=(Math.max(0,b-a)/d*100)+'%';}
function renderEditorSegments(){const root=$('editorSegments');root.innerHTML='';if(!editorSegments.length){root.innerHTML='<div class="editor-segments-empty">Noch keine zusätzlichen Schnitte – IN und OUT setzen und hinzufügen.</div>';return;}editorSegments.forEach((seg,index)=>{const row=document.createElement('div');row.className='editor-segment';const label=document.createElement('span');label.textContent='Clip '+(index+1)+' · '+editorTime(seg.start)+' – '+editorTime(seg.end)+' · '+editorTime(seg.end-seg.start);const remove=document.createElement('button');remove.className='secondary';remove.textContent='Entfernen';remove.onclick=()=>{editorSegments.splice(index,1);renderEditorSegments();};const jump=document.createElement('button');jump.className='secondary';jump.textContent='Ansehen';jump.onclick=()=>{const v=$('editorVideo');v.currentTime=seg.start;v.play().catch(()=>{});};row.append(label,jump,remove);root.append(row);});}
$('editorSeek').oninput=()=>{const v=$('editorVideo');if(v){v.currentTime=Number($('editorSeek').value);$('editorPlayhead').textContent=editorTime(v.currentTime)+' / '+editorTime(v.duration||0);}};
$('editorPlay').onclick=()=>{const v=$('editorVideo');if(!v)return;if(v.paused)v.play().catch(e=>toast(e.message));else v.pause();};
$('editorSpeed').onchange=()=>{const v=$('editorVideo');if(v)v.playbackRate=Number($('editorSpeed').value)||1;};
$('editorSplit').onclick=()=>{const v=$('editorVideo');if(!v)return;const start=Number($('trimStart').value),end=Number($('trimEnd').value),at=v.currentTime;if(at<=start+.05||at>=end-.05){toast('Setze den Abspielkopf innerhalb des ausgewählten Bereichs.');return;}const base=editorSegments.length?[...editorSegments]:[{start,end}];const target=base.findIndex(seg=>at>seg.start+.05&&at<seg.end-.05);if(target<0){toast('Der Abspielkopf liegt in keinem aktiven Clip.');return;}const seg=base[target];base.splice(target,1,{start:seg.start,end:at},{start:at,end:seg.end});editorSegments=base;renderEditorSegments();$('trimStart').value=seg.start;$('trimEnd').value=at;$('trimStart').oninput();$('trimEnd').oninput();updateEditorTimeline();toast('Clip am Abspielkopf geteilt.');};
document.addEventListener('keydown',e=>{if(!e||$('editorPage').classList.contains('hidden')||!editorFile||editorFile.type.startsWith('image/'))return;if(e.target?.matches?.('input,textarea,select,[contenteditable=true]'))return;if(e.code==='Space'){e.preventDefault();$('editorPlay').click();}else if(e.key.toLowerCase()==='i')$('editorSetIn').click();else if(e.key.toLowerCase()==='o')$('editorSetOut').click();else if(e.key.toLowerCase()==='s')$('editorSplit').click();});
$('editorSetIn').onclick=()=>{const v=$('editorVideo');if(!v)return;$('trimStart').value=Math.min(v.currentTime,Number($('trimEnd').value)-.1);$('trimStart').oninput();updateEditorTimeline();};
$('editorSetOut').onclick=()=>{const v=$('editorVideo');if(!v)return;$('trimEnd').value=Math.max(v.currentTime,Number($('trimStart').value)+.1);$('trimEnd').oninput();updateEditorTimeline();};
$('editorAddSegment').onclick=()=>{const start=Number($('trimStart').value),end=Number($('trimEnd').value);if(!(end>start)){toast('Der OUT-Punkt muss hinter IN liegen.');return;}if(editorSegments.some(s=>start<s.end&&end>s.start)){toast('Dieser Bereich überschneidet sich mit einem vorhandenen Schnitt.');return;}editorSegments.push({start,end});editorSegments.sort((a,b)=>a.start-b.start);renderEditorSegments();toast('Schnitt zur Liste hinzugefügt.');};
$('trimStart').addEventListener('input',updateEditorTimeline);$('trimEnd').addEventListener('input',updateEditorTimeline);

$('editorExport').onclick=async()=>{if(!editorFile)return;const btn=$('editorExport');btn.disabled=true;try{if(editorFile.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp)$/i.test(editorFile.name)){const img=$('editorImage'),canvas=document.createElement('canvas'),angle=editorRotation*Math.PI/180,w=img.naturalWidth,h=img.naturalHeight,swap=editorRotation%180!==0;canvas.width=swap?h:w;canvas.height=swap?w:h;const ctx=canvas.getContext('2d');ctx.filter='brightness('+$('imageBrightness').value+'%)';ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle);ctx.drawImage(img,-w/2,-h/2,w,h);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Bildexport fehlgeschlagen.');await saveEditorExport(blob,editorFile.name.replace(/\.[^.]+$/,'')+'-KSR.png','screenshots');}else{const v=$('editorVideo');if(!v.captureStream)throw Error('Dieser Medientyp kann in dieser Version nicht direkt exportiert werden.');const segments=editorSegments.length?[...editorSegments]:[{start:Number($('trimStart').value),end:Number($('trimEnd').value)}];segments.sort((a,b)=>a.start-b.start);if(segments.some(s=>!(s.end>s.start)||s.start<0||s.end>(v.duration||0)+.1))throw Error('Bitte prüfe deine Schnittbereiche.');v.pause();const media=v.captureStream();const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')?'video/webm;codecs=vp9,opus':'video/webm';const rec=new MediaRecorder(media,{mimeType:mime});const parts=[];rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};const stopped=new Promise(resolve=>rec.onstop=resolve);const seek=async time=>{if(Math.abs(v.currentTime-time)<.04)return;await new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error('Video-Sprung fehlgeschlagen.'));},cleanup=()=>{v.removeEventListener('seeked',done);v.removeEventListener('error',fail);};v.addEventListener('seeked',done,{once:true});v.addEventListener('error',fail,{once:true});v.currentTime=time;});};const waitSegment=async end=>{await new Promise((resolve,reject)=>{let raf=0;const tick=()=>{if(v.currentTime>=end-.025||v.ended){v.pause();if(rec.state==='recording')rec.pause();resolve();return;}if(v.error){reject(Error('Video konnte nicht weiter gelesen werden.'));return;}raf=requestAnimationFrame(tick);};tick();});};try{await seek(segments[0].start);rec.start(200);for(let i=0;i<segments.length;i++){if(rec.state==='paused')rec.resume();await v.play();await waitSegment(segments[i].end);if(i<segments.length-1)await seek(segments[i+1].start);}if(rec.state!=='inactive')rec.stop();await stopped;}catch(err){if(rec.state!=='inactive')rec.stop();await stopped;throw err;}finally{v.pause();media.getTracks().forEach(t=>t.stop());}const blob=new Blob(parts,{type:mime});if(!blob.size)throw Error('Videoexport ist leer.');await saveEditorExport(blob,editorFile.name.replace(/\.[^.]+$/,'')+'-KSR-cut.webm','clips');}}catch(e){toast(e.message);}finally{btn.disabled=false;}};

document.querySelectorAll('.hotkey-row input[id^="hotkey"]').forEach(el=>{el.readOnly=true;el.title='Klicken und danach eine Taste oder eine Kombination mit Strg, Umschalt oder Alt drücken';el.addEventListener('click',()=>{el.dataset.previousKey=el.value;el.readOnly=false;el.value='Tastenkombination drücken …';el.focus();});el.addEventListener('keydown',e=>{e.preventDefault();if(['Shift','Control','Alt','Meta'].includes(e.key))return;const aliases={' ':'Space','ArrowUp':'Up','ArrowDown':'Down','ArrowLeft':'Left','ArrowRight':'Right','Escape':'Esc'};const key=aliases[e.key]||(e.key.length===1?e.key.toUpperCase():e.key);if(!/^(?:[A-Z0-9]|F(?:[1-9]|1[01])|Space|Tab|Enter|Esc|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/.test(key)){toast('Diese Taste ist nicht verfügbar. F12 ist reserviert.');return;}const modifiers=[];if(e.ctrlKey)modifiers.push('Control');if(e.altKey)modifiers.push('Alt');if(e.shiftKey)modifiers.push('Shift');if(e.metaKey)modifiers.push('Super');el.value=[...modifiers,key].join('+');el.readOnly=true;});el.addEventListener('blur',()=>{if(!el.readOnly){el.value=el.dataset.previousKey||'F8';el.readOnly=true;}});});
async function toggleRecording(){if(recording){stopCapture();return;}await startCapture();}$('recordBtn').onclick=toggleRecording;$('previewBtn').onclick=togglePreview;$('pauseBtn').onclick=togglePause;$('saveHotkeys').onclick=async()=>{const keys={toggle:$('hotkeyToggle').value.trim(),replay:$('hotkeyReplay').value.trim(),show:$('hotkeyShow').value.trim(),screenshot:$('hotkeyScreenshot').value.trim(),overlay:$('hotkeyOverlay').value.trim()};const behavior={toggle:$('hotkeyToggleMode').value,replay:$('hotkeyReplayMode').value,show:$('hotkeyShowMode').value,screenshot:$('hotkeyScreenshotMode').value,overlay:$('hotkeyOverlayMode').value};try{const saved=await window.rec.setHotkeys({keys,behavior});setActiveHotkeys(saved?.keys||keys);for(const [id,key] of [['hotkeyToggle','toggle'],['hotkeyReplay','replay'],['hotkeyShow','show'],['hotkeyScreenshot','screenshot'],['hotkeyOverlay','overlay']])if(saved?.keys?.[key])$(id).value=saved.keys[key];localHotkeyBehavior=behavior;localFallbackHotkeys=new Set([...(saved?.localOnly||[])]);const fallbackText=Object.entries(saved?.fallbacks||{}).map(([key,combo])=>key+' ist belegt – KSR verwendet '+combo.replace('CommandOrControl','Strg').replace('Control','Strg').replace('Shift','Umschalt').replaceAll('+',' + ')).join('; ');toast([saved?.failures?.length?'Nicht verfügbar: '+saved.failures.join(', '):'',fallbackText,'Hotkeys gespeichert.'].filter(Boolean).join(' '),5000,!!(saved?.failures?.length||fallbackText));}catch(e){toast(e.message);}};
let localFallbackHotkeys=new Set(),localHotkeyBehavior={},localHoldTimers=new Map();window.rec.getHotkeys().then(saved=>{const keys=saved.keys||{},behavior=saved.behavior||{};localHotkeyBehavior=behavior;setActiveHotkeys(keys);for(const [id,key] of [['hotkeyToggle','toggle'],['hotkeyReplay','replay'],['hotkeyShow','show'],['hotkeyScreenshot','screenshot'],['hotkeyOverlay','overlay']])if(keys[key])$(id).value=keys[key];for(const [id,key] of [['hotkeyToggleMode','toggle'],['hotkeyReplayMode','replay'],['hotkeyShowMode','show'],['hotkeyScreenshotMode','screenshot'],['hotkeyOverlayMode','overlay']])if(behavior[key])$(id).value=behavior[key];localFallbackHotkeys=new Set([...(saved.failures||[]),...(saved.localOnly||[])]);if(Object.keys(saved.fallbacks||{}).length)toast(Object.entries(saved.fallbacks).map(([key,combo])=>key+' ist belegt – KSR nutzt '+combo.replace('CommandOrControl','Strg').replace('Control','Strg').replace('Shift','Umschalt').replaceAll('+',' + ')).join('; '),5000,true);else if(saved.failures?.length)toast('Nicht verfügbar: '+saved.failures.join(', '),5000,true);}).catch(()=>{});
function openWatermarkCache(){return new Promise((resolve,reject)=>{const req=indexedDB.open('ksr-local-assets',1);req.onupgradeneeded=()=>req.result.createObjectStore('assets');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function readCachedWatermark(){const db=await openWatermarkCache();return new Promise((resolve,reject)=>{const tx=db.transaction('assets','readonly'),req=tx.objectStore('assets').get('central-watermark');req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);});}
async function cacheWatermark(blob){const db=await openWatermarkCache();return new Promise((resolve,reject)=>{const tx=db.transaction('assets','readwrite');tx.objectStore('assets').put(blob,'central-watermark');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
async function showWatermarkBlob(blob){if(watermarkIsCustom)return;const url=URL.createObjectURL(blob),img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});watermarkImage=img;watermarkIsCustom=false;$('watermarkPreview').src=url;$('watermarkPreview').classList.remove('hidden');const previewMark=$('capturePreviewWatermark');if(previewMark){previewMark.src=url;previewMark.classList.toggle('hidden',!previewOnly);}$('watermarkStatus').textContent='Standard-Wasserzeichen aktiv.';updateWatermarkControls();}
async function loadWatermark(force=false){try{if(!force){const cached=await readCachedWatermark();if(cached){await showWatermarkBlob(cached);return;}}$('watermarkStatus').textContent='Lade zentrales Wasserzeichen …';const response=await fetch('https://rec-studio-media-api-production.up.railway.app/api/watermark',{cache:'no-store'});if(!response.ok)throw Error('HTTP '+response.status);const blob=await response.blob();await cacheWatermark(blob);await showWatermarkBlob(blob);}catch(e){if(!watermarkImage){$('watermarkStatus').textContent='Wasserzeichen offline nicht verfügbar – bitte bei Bedarf manuell aktualisieren.';}$('watermarkPreview').classList.toggle('hidden',!watermarkImage);}}
const watermarkDefaults={opacity:70,size:18,position:'bottom-right'};
let watermarkIsCustom=false;
let watermarkSettings={...watermarkDefaults};
try{watermarkSettings={...watermarkDefaults,...JSON.parse(localStorage.getItem('ksr-watermark-settings')||'{}')};}catch{}
function saveWatermarkSettings(){watermarkSettings={opacity:Number($('watermarkOpacity')?.value??70),size:Number($('watermarkSize')?.value??18),position:$('watermarkPosition')?.value||'bottom-right'};localStorage.setItem('ksr-watermark-settings',JSON.stringify(watermarkSettings));$('watermarkOpacityValue').textContent=watermarkSettings.opacity+' %';$('watermarkSizeValue').textContent=watermarkSettings.size+' %';}
function watermarkDataForNative(){return watermarkIsCustom?localStorage.getItem('ksr-custom-watermark')||null:null;}
function watermarkNativeOptions(){return watermarkIsCustom?{...watermarkSettings}:null;}
function updateWatermarkControls(){const tuning=document.querySelector('.watermark-tuning');if(tuning)tuning.classList.toggle('hidden',!watermarkIsCustom);}
function applyWatermarkPreviewSettings(){const mark=$('capturePreviewWatermark');if(!mark||!watermarkIsCustom)return;const pos=watermarkSettings.position;mark.style.opacity=String(watermarkSettings.opacity/100);mark.style.width=watermarkSettings.size+'%';mark.style.maxWidth='none';mark.style.maxHeight='none';mark.style.left=pos.endsWith('left')?'3%':'auto';mark.style.right=pos.endsWith('right')?'3%':'auto';mark.style.top=pos.startsWith('top')?'5%':'auto';mark.style.bottom=pos.endsWith('bottom')?'5%':'auto';}
async function loadCustomWatermark(){
 try{
  const ownerAdmin=currentAdminUserId===KSR_ADMIN_DISCORD_ID;
  if(!ownerAdmin&&!customWatermarkAllowed)return false;
  let saved=localStorage.getItem('ksr-custom-watermark');
  if(!saved&&ownerAdmin){saved=localStorage.getItem('ksr-admin-watermark');if(saved){localStorage.setItem('ksr-custom-watermark',saved);localStorage.removeItem('ksr-admin-watermark');}}
  if(!saved)return false;
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=saved;});
  watermarkImage=img;watermarkIsCustom=true;$('watermarkPreview').src=saved;$('watermarkPreview').classList.remove('hidden');const previewMark=$('capturePreviewWatermark');if(previewMark){previewMark.src=saved;previewMark.classList.toggle('hidden',!previewOnly);}
  $('watermarkStatus').textContent='Eigenes Wasserzeichen aktiv – Standard-Wasserzeichen ersetzt.';updateWatermarkControls();applyWatermarkPreviewSettings();return true;
 }catch(error){console.warn('Custom watermark could not be loaded:',error);return false;}
}
for(const id of ['watermarkOpacity','watermarkSize','watermarkPosition']){const el=$(id);if(el){el.value=String(watermarkSettings[id==='watermarkOpacity'?'opacity':id==='watermarkSize'?'size':'position']);el.addEventListener('input',()=>{saveWatermarkSettings();applyWatermarkPreviewSettings();});el.addEventListener('change',()=>{saveWatermarkSettings();applyWatermarkPreviewSettings();});}}
saveWatermarkSettings();updateWatermarkControls();
loadCustomWatermark().then(loaded=>{if(!loaded)loadWatermark();});
$('watermarkRefresh').onclick=async()=>{if(await loadCustomWatermark())return;watermarkIsCustom=false;await loadWatermark(true);updateWatermarkControls();};
const KSR_ADMIN_DISCORD_ID='1493110334280564807';
$('adminRefreshLogs')?.addEventListener('click',async()=>{
 const button=$('adminRefreshLogs'),view=$('adminLogView');button.disabled=true;
 try{
  if(currentAdminUserId!==KSR_ADMIN_DISCORD_ID)throw new Error('Keine Administratorberechtigung.');
  const result=await window.rec.getAdminDiagnostics(currentAdminUserId);
  view.textContent=result?.text||'Noch keine Protokolleinträge vorhanden.';
  $('adminLogUpdated').textContent='Aktualisiert: '+new Date().toLocaleTimeString();
 }catch(error){view.textContent='Protokoll konnte nicht geladen werden: '+error.message;}
 finally{button.disabled=false;}
});
$('adminWatermarkFile')?.addEventListener('change',async event=>{
 const file=event.target.files?.[0];if(!file)return;
 if(currentAdminUserId!==KSR_ADMIN_DISCORD_ID){toast('Nur der KSR-Administrator kann dieses Admin-Wasserzeichen ändern.');event.target.value='';return;}
 if(file.size>1500000){toast('Bitte ein Bild mit höchstens 1,5 MB auswählen.');event.target.value='';return;}
 try{
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=data;});
  localStorage.setItem('ksr-admin-watermark',data);watermarkImage=img;
  $('adminWatermarkPreview').src=data;$('adminWatermarkPreview').classList.remove('hidden');
  $('watermarkPreview').src=data;$('watermarkPreview').classList.remove('hidden');
  $('adminWatermarkStatus').textContent='Admin-Wasserzeichen gespeichert und aktiv.';
  $('watermarkStatus').textContent='Admin-Wasserzeichen lokal aktiv.';
 }catch(error){toast('Wasserzeichen konnte nicht gespeichert werden: '+error.message);}
});
$('adminWatermarkReset')?.addEventListener('click',async()=>{
 if(currentAdminUserId!==KSR_ADMIN_DISCORD_ID)return;
 localStorage.removeItem('ksr-admin-watermark');
 $('adminWatermarkPreview').classList.add('hidden');$('adminWatermarkPreview').removeAttribute('src');
 $('adminWatermarkStatus').textContent='Admin-Wasserzeichen entfernt.';
 watermarkImage=null;await loadWatermark(true);if(customWatermarkAllowed)await loadCustomWatermark();
});
document.querySelectorAll('.nav[data-tab]').forEach(button=>button.addEventListener('click',()=>{
 if(button.dataset.tab==='admin'&&currentAdminUserId===KSR_ADMIN_DISCORD_ID)$('adminRefreshLogs')?.click();
}));
function updateAdminDiagnostics(user={}){
 let userId=String(user?.userId||user?.id||user?.discordUserId||user?.discordId||user?.discord?.id||user?.user?.id||user?.account?.id||'');
 const token=String(user?.appToken||communityToken||'');
 if(!userId&&token){try{const part=token.split('.')[0];const raw=atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'='));const bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));const payload=JSON.parse(new TextDecoder().decode(bytes));userId=String(payload.id||payload.userId||payload.discordId||payload.sub||'');}catch{}}
 if(userId)currentAdminUserId=userId;else if(token)currentAdminUserId='';
 const isAdmin=currentAdminUserId===KSR_ADMIN_DISCORD_ID;
 $('adminNav')?.classList.toggle('hidden',!isAdmin);
 if(!isAdmin&&document.getElementById('adminPage')&&!$('adminPage').classList.contains('hidden'))showMainPage('home');
 if(isAdmin){loadAdminWatermark();$('adminPage')?.classList.remove('admin-locked');}else $('adminPage')?.classList.add('admin-locked');
}
function setDiscordEligibility(result){
 if(result?.appToken&&Number(result.appTokenExpiresAt)>Date.now()){communityToken=result.appToken;communityTokenExpiresAt=Number(result.appTokenExpiresAt);localStorage.setItem('ksr-community-token',communityToken);localStorage.setItem('ksr-community-token-expiry',String(communityTokenExpiresAt));}
 updateAdminDiagnostics(result);
 if(currentAdminUserId===KSR_ADMIN_DISCORD_ID){loadCustomWatermark();$('adminRefreshLogs')?.click();}
 const status=$('discordLinkStatus'),label=$('customWatermarkLabel'),file=$('customWatermarkFile'),button=$('discordConnectBtn');
 discordLinked=(result?.status==='connected'||result?.status==='eligible')&&Number(result.expiresAt)>Date.now();
 if(result?.appToken&&Number(result.appTokenExpiresAt)>Date.now()){communityToken=result.appToken;communityTokenExpiresAt=Number(result.appTokenExpiresAt);localStorage.setItem('ksr-community-token',communityToken);localStorage.setItem('ksr-community-token-expiry',String(communityTokenExpiresAt));}
 if(button){button.disabled=!!communityToken;button.textContent=communityToken?(window.KSRI18n?.language==='en'?'Discord connected':'Discord verbunden'):(window.KSRI18n?.language==='en'?'Connect Discord account':'Discord-Konto verbinden');}
 const accountStatus=$('communityAccountStatus');if(accountStatus)accountStatus.textContent=communityToken?(window.KSRI18n?.language==='en'?'Connected · Share videos directly from your library.':'Verbunden · Teile Videos direkt aus deiner Bibliothek.'):(window.KSRI18n?.language==='en'?'Not connected · Connect Discord in Settings → Video quality.':'Nicht verbunden · Verbinde Discord unter Einstellungen → Videoqualität.');
 customWatermarkAllowed=discordLinked&&result?.canUseCustomWatermark===true;
 const ownerAdmin=currentAdminUserId===KSR_ADMIN_DISCORD_ID;const canUpload=ownerAdmin||customWatermarkAllowed;file.disabled=!canUpload;label.classList.toggle('disabled',!canUpload);label.textContent=ownerAdmin?'Eigenes Admin-Wasserzeichen auswählen':'Eigenes Wasserzeichen auswählen';
 const en=window.KSRI18n?.language==='en';
 if(discordLinked){
  status.textContent=customWatermarkAllowed
   ?(en?'Discord connected · Custom watermark unlocked on '+result.guildName+' ('+result.humanCount+' real members).':'Discord verbunden · Eigenes Wasserzeichen freigeschaltet auf '+result.guildName+' ('+result.humanCount+' echte Mitglieder).')
   :(en?'Discord connected · The watermark is smaller. Custom watermark requires Administrator permission on a shared server with the bot and at least 50 real members.':'Discord verbunden · Das Wasserzeichen ist kleiner. Für ein eigenes Wasserzeichen brauchst du Administratorrechte auf einem gemeinsamen Server mit dem Bot und mindestens 50 echten Mitgliedern.');
 }else status.textContent=en?'Not connected. Connect Discord to reduce the watermark size.':'Noch nicht verbunden. Verbinde Discord, damit das Wasserzeichen kleiner wird.';
 if(customWatermarkAllowed||currentAdminUserId===KSR_ADMIN_DISCORD_ID)loadCustomWatermark().then(loaded=>{if(!loaded)loadWatermark();});
 else if(!localStorage.getItem('ksr-custom-watermark'))loadWatermark();
 return discordLinked;
}
function runDiscordHumanCheck(){
 const en=window.KSRI18n?.language==='en';
 return new Promise(resolve=>{
  const overlay=document.createElement('div');overlay.className='ksr-human-overlay';
  const card=document.createElement('div');card.className='ksr-human-card';
  const title=document.createElement('h2');title.textContent=en?'Human verification':'Menschlichkeitsprüfung';
  const instruction=document.createElement('p');instruction.className='ksr-human-instruction';
  const grid=document.createElement('div');grid.className='ksr-human-grid';
  const error=document.createElement('p');error.className='ksr-human-error';error.setAttribute('aria-live','polite');
  const actions=document.createElement('div');actions.className='ksr-human-actions';
  const cancel=document.createElement('button');cancel.className='secondary';cancel.textContent=en?'Cancel':'Abbrechen';
  const submit=document.createElement('button');submit.className='primary';submit.textContent=en?'Verify':'Prüfen';
  actions.append(cancel,submit);card.append(title,instruction,grid,error,actions);overlay.append(card);document.body.append(overlay);
  let selected=new Set(),answer=[];
  const symbols=['⭐','🔷','🍀','🔺','🌙','❤️','⚡','🎵'];
  function makeChallenge(){
   selected=new Set();error.textContent='';
   const target=symbols[Math.floor(Math.random()*symbols.length)];
   const other=symbols.filter(x=>x!==target).sort(()=>Math.random()-.5).slice(0,6);
   const tiles=Array.from({length:3},()=>target).concat(other).sort(()=>Math.random()-.5);
   answer=tiles.map((x,i)=>x===target?i:-1).filter(i=>i>=0);
   instruction.textContent=en?'Select every tile showing '+target+'.':'Wähle alle Felder aus, auf denen '+target+' zu sehen ist.';
   grid.replaceChildren();
   tiles.forEach((symbol,index)=>{
    const tile=document.createElement('button');tile.type='button';tile.className='ksr-human-tile';tile.textContent=symbol;tile.setAttribute('aria-pressed','false');
    tile.addEventListener('click',()=>{if(selected.has(index)){selected.delete(index);tile.classList.remove('selected');tile.setAttribute('aria-pressed','false');}else{selected.add(index);tile.classList.add('selected');tile.setAttribute('aria-pressed','true');}});
    grid.append(tile);
   });
  }
  function finish(value){overlay.remove();resolve(value);}
  cancel.addEventListener('click',()=>finish(false));
  submit.addEventListener('click',()=>{
   if(selected.size===answer.length&&answer.every(i=>selected.has(i))){finish(true);return;}
   error.textContent=en?'That was not correct. Try the new challenge.':'Das war leider nicht richtig. Versuche die neue Aufgabe.';
   makeChallenge();
  });
  makeChallenge();
 });
}
try{const cached=JSON.parse(localStorage.getItem('ksr-discord-eligibility')||'null');if(cached)setDiscordEligibility(cached);}catch{}
updateAdminDiagnostics(communityToken ? {appToken:communityToken} : {});
$('discordConnectBtn').addEventListener('click',async()=>{
 const button=$('discordConnectBtn'),status=$('discordLinkStatus');button.disabled=true;status.textContent=window.KSRI18n?.language==='en'?'Connecting Discord …':'Verbinde Discord …';
 try{
  const bytes=new Uint8Array(24);crypto.getRandomValues(bytes);const code=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const base='https://kingsnowy-bot.up.railway.app';
  const start=await fetch(base+'/api/recording/link/start?code='+code,{cache:'no-store'});const startData=await start.json();
  if(!start.ok||!startData.authorizeUrl)throw Error(startData.error||'Discord-Verbindung konnte nicht gestartet werden.');
  await window.rec.openExternal(startData.authorizeUrl);
  status.textContent=window.KSRI18n?.language==='en'?'Confirm Discord in your browser. Then complete the human check here …':'Bestätige Discord im Browser. Danach löse hier den Menschlichkeitstest …';const accountStatus=$('communityAccountStatus');if(accountStatus)accountStatus.textContent=window.KSRI18n?.language==='en'?'Waiting for Discord authorization …':'Warte auf Discord-Bestätigung …';
  let result=null;
  for(let i=0;i<90;i++){await new Promise(resolve=>setTimeout(resolve,2000));const response=await fetch(base+'/api/recording/link/status?code='+code,{cache:'no-store'});const data=await response.json();if(data.status!=='pending'){result=data;break;}}
  if(!result)throw Error(window.KSRI18n?.language==='en'?'Timed out. Please connect again.':'Zeitüberschreitung. Bitte erneut verbinden.');
  if(result.status!=='connected')throw Error(result.reason||(window.KSRI18n?.language==='en'?'Discord connection failed.':'Discord-Verbindung fehlgeschlagen.'));
  status.textContent=window.KSRI18n?.language==='en'?'Complete the human check …':'Bitte den Menschlichkeitstest abschließen …';
  if(!await runDiscordHumanCheck()){status.textContent=window.KSRI18n?.language==='en'?'Human check cancelled. Discord was not linked.':'Menschlichkeitstest abgebrochen. Discord wurde nicht verknüpft.';return;}
  localStorage.setItem('ksr-discord-eligibility',JSON.stringify(result));setDiscordEligibility(result);
  toast(window.KSRI18n?.language==='en'?'Discord connected successfully.':'Discord erfolgreich verbunden.');
 }catch(error){status.textContent=error.message||'Discord-Verbindung fehlgeschlagen.';toast(status.textContent);}
 finally{button.disabled=!!communityToken;}
});
$('customWatermarkFile').addEventListener('change',async event=>{
 const file=event.target.files?.[0];if(!file)return;
 const ownerAdmin=currentAdminUserId===KSR_ADMIN_DISCORD_ID;if(!ownerAdmin&&!customWatermarkAllowed){toast('Dafür brauchst du Administratorrechte auf einem gemeinsamen Discord-Server mit mindestens 50 echten Mitgliedern.');event.target.value='';return;}
 if(file.size>1500000){toast(window.KSRI18n?.language==='en'?'Please choose an image no larger than 1.5 MB.':'Bitte ein Bild mit höchstens 1,5 MB auswählen.');event.target.value='';return;}
 try{
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=data;});
  localStorage.removeItem('ksr-admin-watermark');localStorage.setItem('ksr-custom-watermark',data);watermarkImage=img;watermarkIsCustom=true;$('watermarkPreview').src=data;$('watermarkPreview').classList.remove('hidden');$('watermarkStatus').textContent='Eigenes Wasserzeichen aktiv – Standard-Wasserzeichen wurde ersetzt.';updateWatermarkControls();applyWatermarkPreviewSettings();
 }catch(error){toast((window.KSRI18n?.language==='en'?'Could not load image: ':'Bild konnte nicht geladen werden: ')+error.message);}
});
const firstLaunch=$('firstLaunchScreen');
if(firstLaunch){
 const picker=$('firstLaunchLanguage');
 window.rec.getVersion().then(version=>{
  window.__ksrCurrentVersion=version;
  const previous=localStorage.getItem('ksr-first-launch-version');
  if(previous!==version){firstLaunch.classList.remove('hidden');picker.value=window.KSRI18n?.language||'en';}
 });
 $('firstLaunchContinue').addEventListener('click',()=>{
  window.KSRI18n?.setLanguage(picker.value,true);
  const version=window.__ksrCurrentVersion||'unknown';
  localStorage.setItem('ksr-first-launch-version',version);
  firstLaunch.classList.add('hidden');
  document.dispatchEvent(new CustomEvent('ksr-first-launch-complete'));
 });
 $('firstLaunchWebsite').addEventListener('click',()=>window.rec.openExternal('https://kingsnowy.up.railway.app/'));
 $('firstLaunchBot').addEventListener('click',()=>window.rec.openExternal('https://kingsnowy-bot.up.railway.app/invite'));
}
let hotkeyActionBusy=false;window.rec.on('hotkey-overlay',()=>{if(recording||replayCaptureActive){overlayManualVisible=true;overlayCounterVisible=!overlayCounterVisible;}else{overlayManualVisible=!overlayManualVisible;overlayCounterVisible=overlayManualVisible;}desktopOverlay();toast(overlayCounterVisible?'Overlay-Zähler eingeschaltet':'Overlay-Zähler ausgeschaltet',2200,true);});window.rec.on('hotkey-toggle',async()=>{if(hotkeyActionBusy)return;hotkeyActionBusy=true;try{if(recording){stopCapture(true);return;}activeAudioRecorder=false;showMainPage('record');mode=prefs.mode||'screen';await loadSources();await toggleRecording();}catch(e){toast(e.message||'Recording could not be started.',6000,true);}finally{hotkeyActionBusy=false;}});window.rec.on('hotkey-replay',()=>{if(!hotkeyActionBusy)saveReplay(true);});window.rec.on('hotkey-show',()=>window.rec.show());window.rec.on('hotkey-screenshot',async()=>{if(hotkeyActionBusy)return;hotkeyActionBusy=true;try{mode=prefs.mode||'screen';await loadSources();await screenshot(true);}catch(e){toast(e.message||'Screenshot could not be created.',5000,true);}finally{hotkeyActionBusy=false;}});window.rec.on('hotkey-error',d=>toast(d.message||'Hotkey not available',5000,true));
function localKeyName(e){return e.key?.length===1?e.key.toUpperCase():({' ':'Space','ArrowUp':'Up','ArrowDown':'Down','ArrowLeft':'Left','ArrowRight':'Right','Escape':'Esc'}[e.key]||e.key);}
function localKeyCombo(e){const mods=[];if(e.ctrlKey)mods.push('Control');if(e.altKey)mods.push('Alt');if(e.shiftKey)mods.push('Shift');if(e.metaKey)mods.push('Super');return [...mods,localKeyName(e)].join('+');}
function localHotkeyAction(combo){for(const [name,id] of [['toggle','hotkeyToggle'],['replay','hotkeyReplay'],['show','hotkeyShow'],['screenshot','hotkeyScreenshot'],['overlay','hotkeyOverlay']])if($(id)?.value===combo)return name;return null;}
document.addEventListener('keydown',e=>{if(e.repeat||e.target?.matches?.('input,textarea,select,[contenteditable=true]'))return;const combo=localKeyCombo(e),action=localHotkeyAction(combo);if(!action||!localFallbackHotkeys.has(combo))return;e.preventDefault();if(localHotkeyBehavior[action]==='hold'){if(localHoldTimers.has(combo))return;const timer=setTimeout(()=>{localHoldTimers.delete(combo);window.rec.emitLocalHotkey?.(action);},1800);localHoldTimers.set(combo,timer);}else window.rec.emitLocalHotkey?.(action);});
document.addEventListener('keyup',e=>{const key=localKeyName(e);for(const [combo,timer] of localHoldTimers){if(combo===key||combo.endsWith('+'+key)){clearTimeout(timer);localHoldTimers.delete(combo);}}});

['prefMode','prefMic','prefSystem','prefMicDevice','prefFps','prefBitrate','prefReplayEnabled','prefReplayLength','audioMasterMute','micMuted','systemMuted','audioPreset'].forEach(id=>$(id).addEventListener('change',()=>{if(id==='prefReplayLength')$('prefReplayValue').textContent=$('prefReplayLength').value+' Sek.';if(id==='audioPreset')applyAudioPreset($('audioPreset').value);savePrefs();}));
['micVolume','systemVolume'].forEach(id=>$(id).addEventListener('input',()=>{$(id+'Value').textContent=$(id).value+' %';savePrefs();}));
$('prefReplayLength').oninput=()=>{$('prefReplayValue').textContent=$('prefReplayLength').value+' Sek.';};
$('prefMicDevice').onchange=()=>{prefs.micDevice=$('prefMicDevice').value;savePrefs();};
$('audioRecordBtn').onclick=()=>recording?stopCapture():startCapture();
$('audioPauseBtn').onclick=togglePause;
$('audioMicToggle').onchange=()=>{if(recording){$('audioMicToggle').checked=true;toast('Das Mikrofon kann während einer Aufnahme nicht deaktiviert werden.');}};
$('audioMicDevice').onchange=()=>{if(!recording)startAudioMeter();prefs.micDevice=$('audioMicDevice').value;localStorage.setItem('ksr-preferences',JSON.stringify(prefs));if($('prefMicDevice'))$('prefMicDevice').value=prefs.micDevice;if(recording)toast('Das neue Mikrofon gilt ab der nächsten Aufnahme.');};
$('openClipsFolder').onclick=()=>window.rec.openFolder('clips');$('openScreensFolder').onclick=()=>window.rec.openFolder('screenshots');
$('checkUpdates').onclick=()=>window.rec.checkUpdates();$('downloadUpdate').onclick=()=>window.rec.downloadUpdate();$('homeUpdateBtn').onclick=()=>{if(updateReadyToInstall)window.rec.installUpdate();else window.rec.downloadUpdate();};
window.rec.on('update:status',d=>{const s=$('updateStatus'),detail=$('updateDetail'),btn=$('downloadUpdate'),homeBtn=$('homeUpdateBtn');if(!s)return;if(d.status==='checking'){updateReadyToInstall=false;s.textContent='Suche läuft …';btn.classList.add('hidden');detail.textContent='Prüfe, ob eine neuere Version veröffentlicht wurde.';}else if(d.status==='available'){updateReadyToInstall=false;s.textContent='Neue Version verfügbar';detail.textContent='Version '+d.version+' herunterladen.';btn.classList.remove('hidden');btn.textContent='Jetzt aktualisieren';if(homeBtn){homeBtn.classList.remove('hidden');homeBtn.textContent='Neue Version '+d.version+' · Aktualisieren';}}else if(d.status==='progress'){s.textContent='Download '+d.percent+' %';btn.textContent='Download läuft …';}else if(d.status==='downloaded'){updateReadyToInstall=true;s.textContent='Update heruntergeladen';detail.textContent='Installiere das Update und starte KingSnowy Recording neu.';btn.classList.remove('hidden');btn.textContent='Installieren und neu starten';if(homeBtn){homeBtn.classList.remove('hidden');homeBtn.textContent='Update installieren · Neustart';}btn.onclick=()=>window.rec.installUpdate();}else if(d.status==='latest'){s.textContent='App ist aktuell';detail.textContent='Du verwendest Version '+d.version+'.';btn.classList.add('hidden');if(homeBtn)homeBtn.classList.add('hidden');}else if(d.status==='error'){s.textContent='Update-Prüfung fehlgeschlagen';detail.textContent=d.message||'Bitte später erneut versuchen.';}else if(d.status==='dev'){s.textContent='Entwicklerversion';detail.textContent='Updates funktionieren in der installierten App.';}});
$('minimizeBtn').onclick=()=>window.rec.minimize();$('maximizeBtn').onclick=()=>window.rec.toggleMaximize();$('closeBtn').onclick=()=>window.rec.hide();window.rec.on('window:maximized',v=>{$('maximizeBtn').textContent=v?'❐':'□';$('maximizeBtn').title=v?'Wiederherstellen':'Vergrößern';});
const shot=document.createElement('button');shot.className='secondary';shot.textContent='▧ Screenshot';shot.onclick=screenshot;$('recordBtn').parentElement.prepend(shot);

loadPrefs();setStatus('Bereit');showMainPage('home');
window.rec.getVersion().then(v=>{const el=$('appVersion');if(el)el.textContent='v'+v;const home=$('homeVersion');if(home)home.textContent='v'+v;}).catch(()=>{});
const behaviorDefaults={closeToTray:true,hotkeysWhenHidden:true,desktopOverlay:true};
function saveAppBehavior(){const next={closeToTray:$('closeToTray').checked,hotkeysWhenHidden:$('hotkeysWhenHidden').checked,desktopOverlay:$('desktopOverlay').checked};window.rec.setBehavior(next).then(()=>{if(!next.desktopOverlay)window.rec.overlayUpdate({recording:false,message:'',visible:false});else if(recording)desktopOverlay();}).catch(e=>toast('App-Verhalten konnte nicht gespeichert werden: '+e.message));}
window.rec.setBehavior({}).then(saved=>{const b={...behaviorDefaults,...saved};$('closeToTray').checked=b.closeToTray;$('hotkeysWhenHidden').checked=b.hotkeysWhenHidden;$('desktopOverlay').checked=b.desktopOverlay;}).catch(()=>{});
['closeToTray','hotkeysWhenHidden','desktopOverlay'].forEach(id=>$(id).addEventListener('change',saveAppBehavior));// No automatic update check: the user starts it from the Update button.


/* Version-aware onboarding: first launch gets the full guide; each new version gets its own change briefing. */
(()=>{
 const $t=id=>document.getElementById(id);
 const backdrop=$t('tutorialBackdrop');
 if(!backdrop)return;
 let step=0,steps=[];
 const guides={
  en:[
   {title:'Welcome to KingSnowy Recording',body:'This short tour shows you how to set up a reliable recording. Your recordings stay on your computer. Nothing is uploaded automatically.',tip:'Start with the quick settings, then make a short test recording before an important session.'},
   {title:'Choose what to capture',body:'On the Recording page, choose the whole screen, a window or a region. The preview lets you check the selected source before recording.',tip:'If you record a specific app, select its window. For everything visible on your display, choose the full screen.'},
   {title:'Set up your audio',body:'Choose whether to capture your microphone, system sound or both. Select the correct microphone and check its input meter on the Voice Recorder page.',tip:'Make a 10-second test and listen back. Microphone permissions may need to be enabled in your operating system.'},
   {title:'Understand quality and Replay',body:'The quality settings balance smooth motion, image detail and file size. Instant Replay keeps a rolling background buffer while the app is open, even when normal video recording is off. Press F9 to save the previous 5–180 seconds.',tip:'Use 30 FPS and balanced quality as a sensible starting point. Keep Instant Replay enabled and wait briefly after opening the app so the buffer can fill.'},
   {title:'Hotkeys and background mode',body:'Default shortcuts: F8 starts or stops recording, F9 requests a Replay clip, F10 opens KingSnowy Recording and F12 takes a screenshot. You can change them in Settings → Hotkeys.',tip:'Hotkeys work while KingSnowy Recording is still running in the system tray. Fully quitting the app disables them. A shortcut must be free system-wide.'},
   {title:'Save and find your files',body:'Clips and screenshots appear in My Clips. Export is a manual action: choose where to save the file. The central video watermark is shared by all users and cannot be changed in the app.',tip:'Open Settings → Files to reveal the local folders. You can reopen this tutorial from the sidebar whenever you need it.'}
  ],
  de:[
   {title:'Willkommen bei KingSnowy Recording',body:'Diese kurze Einführung zeigt dir die wichtigsten Einstellungen für eine zuverlässige Aufnahme. Deine Aufnahmen bleiben auf deinem Computer und werden nicht automatisch hochgeladen.',tip:'Beginne mit den Schnelleinstellungen und teste die Aufnahme kurz, bevor etwas Wichtiges beginnt.'},
   {title:'Aufnahmequelle auswählen',body:'Auf der Aufnahmeseite kannst du den ganzen Bildschirm, ein Fenster oder einen Bereich wählen. In der Vorschau kontrollierst du die Quelle vor dem Start.',tip:'Für ein bestimmtes Programm wählst du dessen Fenster. Für alles Sichtbare nimmst du den gesamten Bildschirm.'},
   {title:'Audio richtig einstellen',body:'Lege fest, ob Mikrofon, Systemton oder beides aufgenommen werden soll. Wähle dein Mikrofon und prüfe den Pegel auf der Seite Diktiergerät.',tip:'Mache eine kurze Testaufnahme und höre sie an. Eventuell musst du Mikrofonrechte im Betriebssystem erlauben.'},
   {title:'Qualität und Replay verstehen',body:'Die Qualitätseinstellungen beeinflussen Flüssigkeit, Bilddetails und Dateigröße. Instant Replay hält einen fortlaufenden Hintergrundpuffer bereit, auch wenn keine normale Videoaufnahme läuft. Mit F9 speicherst du die letzten 5–180 Sekunden.',tip:'30 FPS und Ausgewogen sind ein guter Start. Lass Instant Replay aktiviert und warte nach dem App-Start kurz, damit sich der Puffer füllen kann.'},
   {title:'Hotkeys und Hintergrundbetrieb',body:'Standard: F8 startet oder stoppt die Aufnahme, F9 fordert einen Replay-Clip an, F10 öffnet KingSnowy Recording und F12 erstellt einen Screenshot. Ändern kannst du sie unter Einstellungen → Hotkeys.',tip:'Hotkeys funktionieren, solange KingSnowy Recording im Infobereich weiterläuft. Bei vollständigem Beenden sind sie deaktiviert. Jede Tastenkombination muss systemweit frei sein.'},
   {title:'Dateien speichern und finden',body:'Clips und Screenshots findest du unter Meine Clips. Der Export erfolgt manuell und du wählst den Speicherort. Das zentrale Video-Wasserzeichen ist für alle Nutzer gleich und kann in der App nicht geändert werden.',tip:'Unter Einstellungen → Dateien kannst du die lokalen Ordner öffnen. Über Tutorial in der Seitenleiste kannst du diese Einführung jederzeit erneut starten.'}
  ]
 };
 const updates={
  en:[
   {title:'What’s new in this version',body:'This update adds a guided introduction and a full website tutorial. The guide appears once after an update and explains the new and important areas of KingSnowy Recording.',tip:'The regular tutorial remains available from the sidebar at any time.'},
   {title:'A clearer setup',body:'The introduction covers capture sources, microphone and system audio, quality, Replay, global hotkeys, background mode and manual exports.',tip:'Use the website tutorial for the longer explanations and step-by-step setup checklist.'}
  ],
  de:[
   {title:'Neu in dieser Version',body:'Dieses Update ergänzt eine geführte Einführung und ein ausführliches Website-Tutorial. Nach einem Update erscheint einmalig eine Erklärung der neuen und wichtigen Bereiche von KingSnowy Recording.',tip:'Das normale Tutorial bleibt jederzeit über die Seitenleiste erreichbar.'},
   {title:'Einfacher einrichten',body:'Die Einführung erklärt Aufnahmequellen, Mikrofon und Systemton, Qualität, Replay, globale Hotkeys, Hintergrundbetrieb und den manuellen Export.',tip:'Für ausführlichere Erklärungen und eine Schritt-für-Schritt-Checkliste findest du das Website-Tutorial.'}
  ]
 };
 function lang(){return window.KSRI18n?.language==='de'?'de':'en';}
 function render(){
  const item=steps[step],l=lang();
  $t('tutorialKicker').textContent=(l==='de'?'KSR · Einstieg':'KSR · Getting started');
  $t('tutorialTitle').textContent=item.title;$t('tutorialBody').textContent=item.body;$t('tutorialTip').textContent=item.tip;
  $t('tutorialProgress').innerHTML=steps.map((_,i)=>'<i class="'+(i<=step?'active':'')+'"></i>').join('');
  $t('tutorialBack').textContent=l==='de'?'Zurück':'Back';
  $t('tutorialNext').textContent=step===steps.length-1?(l==='de'?'Fertig':'Finish'):(l==='de'?'Weiter':'Next');
  $t('tutorialSkip').textContent=l==='de'?'Einführung überspringen':'Skip introduction';
  $t('tutorialWebLink').textContent=l==='de'?'Vollständiges Website-Tutorial ↗':'Open full website tutorial ↗';
  $t('tutorialBack').disabled=step===0;
 }
 function close(){backdrop.classList.add('hidden');try{localStorage.setItem('ksr-tutorial-version',window.__ksrCurrentVersion||'1.1.21');}catch{}}
 function open(kind='full'){steps=kind==='updates'?updates[lang()]:guides[lang()];step=0;render();backdrop.classList.remove('hidden');}
 $t('tutorialNext').addEventListener('click',()=>{if(step<steps.length-1){step++;render();}else close();});
 $t('tutorialBack').addEventListener('click',()=>{if(step>0){step--;render();}});
 $t('tutorialSkip').addEventListener('click',close);$t('tutorialClose').addEventListener('click',close);
 $t('openTutorialNav')?.addEventListener('click',()=>open('full'));
 document.addEventListener('ksr-language-changed',()=>{if(!backdrop.classList.contains('hidden')){steps=steps.length===2?updates[lang()]:guides[lang()];step=Math.min(step,steps.length-1);render();}});
 window.rec.getVersion().then(version=>{
  window.__ksrCurrentVersion=version;
  const previous=localStorage.getItem('ksr-tutorial-version');
  const firstLaunchVersion=localStorage.getItem('ksr-first-launch-version');
  if(firstLaunchVersion!==version){
   document.addEventListener('ksr-first-launch-complete',()=>open('full'),{once:true});
  }else if(!previous){open('full');}
  else if(previous!==version){open('full');}
 }).catch(()=>{if(!localStorage.getItem('ksr-tutorial-version'))open('full');});
})();
