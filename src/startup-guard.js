/* Early interaction fallback.
 * This file is loaded before the main renderer so the basic window controls and
 * page navigation remain available even if later renderer initialization fails.
 */
(()=>{
 const rec=window.rec;
 const route=(tab)=>{
  if(tab==='admin'){
   try{if(typeof window.showMainPage==='function')window.showMainPage('admin');}catch(error){console.error('KSR admin navigation:',error);}
   return;
  }
  try{
   if(typeof window.showMainPage==='function'){
    window.showMainPage(tab);
    return;
   }
  }catch(error){
   console.error('KSR navigation fallback:',error);
   try{rec?.diagnostic?.('navigation-fallback',String(error?.stack||error));}catch{}
  }
  const allowed=['home','record','audioRecorder','clips','editor','settings'];
  if(!allowed.includes(tab))return;
  document.querySelectorAll('.content .page').forEach(page=>{
   const active=page.id===tab+'Page';
   page.classList.toggle('hidden',!active);
   page.hidden=!active;
   page.style.setProperty('display',active?'block':'none','important');
   page.setAttribute('aria-hidden',String(!active));
  });
  document.querySelectorAll('.nav[data-tab]').forEach(button=>{
   const active=button.dataset.tab===tab;
   button.classList.toggle('active',active);
   button.setAttribute('aria-current',active?'page':'false');
  });
  const side=document.getElementById('settingsSideNav');
  if(side)side.classList.toggle('hidden',tab!=='settings');
  document.body.dataset.activePage=tab;
 };
 document.addEventListener('click',event=>{
  const target=event.target?.closest?.('button,[role="button"]');
  if(!target)return;
  const id=target.id;
  if(id==='minimizeBtn'||id==='maximizeBtn'||id==='closeBtn'){
   event.preventDefault();event.stopImmediatePropagation();
   try{
    if(id==='minimizeBtn')rec?.minimize?.();
    else if(id==='maximizeBtn')rec?.toggleMaximize?.();
    else rec?.hide?.();
   }catch(error){console.error('KSR window control failed:',error);try{rec?.diagnostic?.('window-control-failed',id+': '+String(error));}catch{}}
   return;
  }
  const captureMode=target.closest('.mode[data-mode]');
  if(captureMode&&typeof window.setMode==='function'){
   event.preventDefault();event.stopImmediatePropagation();
   try{window.setMode(captureMode.dataset.mode);}catch(error){console.error('KSR capture mode fallback:',error);try{rec?.diagnostic?.('capture-mode-fallback-failed',String(error?.stack||error));}catch{}}
   return;
  }
  const captureActions={
   refreshSources:()=>window.refreshCapturePreview?.(),
   sourcePickerToggle:()=>window.toggleSourcePicker?.(),
   sourcePickerDone:()=>window.closeSourcePicker?.(),
   previewBtn:()=>window.togglePreview?.(),
   recordBtn:()=>window.toggleRecording?.(),
   pauseBtn:()=>window.togglePause?.()
  };
  if(Object.prototype.hasOwnProperty.call(captureActions,id)&&typeof captureActions[id]==='function'){
   const action=captureActions[id];
   const available=({refreshSources:window.refreshCapturePreview,sourcePickerToggle:window.toggleSourcePicker,sourcePickerDone:window.closeSourcePicker,previewBtn:window.togglePreview,recordBtn:window.toggleRecording,pauseBtn:window.togglePause})[id];
   if(typeof available==='function'){
    event.preventDefault();event.stopImmediatePropagation();
    try{const result=action();if(result&&typeof result.catch==='function')result.catch(error=>{console.error('KSR capture action failed:',error);try{rec?.diagnostic?.('capture-action-failed',id+': '+String(error?.stack||error));}catch{}});}
    catch(error){console.error('KSR capture action failed:',error);try{rec?.diagnostic?.('capture-action-failed',id+': '+String(error?.stack||error));}catch{}}
    return;
   }
  }
  const nav=target.closest('.nav[data-tab]');
  if(nav){
   event.preventDefault();event.stopImmediatePropagation();
   route(nav.dataset.tab);
   return;
  }
  const settingsButton=target.closest('.settings-side-btn[data-settings-tab]');
  if(settingsButton){
   event.preventDefault();event.stopImmediatePropagation();
   const name=settingsButton.dataset.settingsTab;
   const panel=document.querySelector('.settings-panel[data-settings-panel="'+name+'"]');
   const valid=!!panel;
   const selected=valid?name:'capture';
   document.querySelectorAll('.settings-side-btn').forEach(button=>{
    const active=button.dataset.settingsTab===selected;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
   });
   document.querySelectorAll('.settings-panel').forEach(section=>{
    const active=section.dataset.settingsPanel===selected;
    section.classList.toggle('active',active);
    section.hidden=!active;
    section.setAttribute('aria-hidden',String(!active));
   });
   const panels=document.querySelector('.settings-panels');
   if(panels)panels.scrollTop=0;
   if(selected==='audio'&&typeof window.getDevices==='function'){
    try{window.getDevices();}catch(error){console.warn('KSR audio device refresh failed:',error);}
   }
   return;
  }
  if(id==='goRecordNow'||id==='goLibraryNow'){
   event.preventDefault();event.stopImmediatePropagation();
   route(id==='goRecordNow'?'record':'clips');
  }
 },true);
 window.addEventListener('error',event=>{
  try{rec?.diagnostic?.('renderer-uncaught-error',JSON.stringify({message:event.message||'unknown',file:event.filename||'',line:event.lineno||0,column:event.colno||0}));}catch{}
 });
 window.addEventListener('unhandledrejection',event=>{
  try{rec?.diagnostic?.('renderer-unhandled-rejection',String(event.reason?.stack||event.reason||'unknown'));}catch{}
 });
 try{
  rec?.getVersion?.().then(version=>{
   const label=document.getElementById('appVersion');
   const home=document.getElementById('homeVersion');
   if(label)label.textContent='v'+version;
   if(home)home.textContent='v'+version;
  }).catch(error=>console.warn('KSR early version check failed:',error));
 }catch(error){console.warn('KSR early startup check failed:',error);}
})();
