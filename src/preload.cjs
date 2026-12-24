const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rec', {
 loadBackground:()=>ipcRenderer.invoke('background:load'), openExternal:url=>ipcRenderer.invoke('app:open-external',url), setLanguage:language=>ipcRenderer.invoke('app:language',language), getVersion:()=>ipcRenderer.invoke('app:version'), exportDiagnostics:()=>ipcRenderer.invoke('admin:export-diagnostics'), diagnostic:(stage,detail='')=>ipcRenderer.send('diagnostic:event',{stage,detail}), setBehavior:data=>ipcRenderer.invoke('app:behavior',data), overlayUpdate:data=>ipcRenderer.send('overlay:update',data), sources:type=>ipcRenderer.invoke('capture:sources',type), source:id=>ipcRenderer.invoke('capture:source',id),
 setHotkeys:k=>ipcRenderer.invoke('hotkeys:set',k), getHotkeys:()=>ipcRenderer.invoke('hotkeys:get'), emitLocalHotkey:action=>ipcRenderer.send('hotkey:local',action), minimize:()=>ipcRenderer.invoke('app:minimize'), toggleMaximize:()=>ipcRenderer.invoke('app:maximize-toggle'),
 hide:()=>ipcRenderer.invoke('app:hide'), show:()=>ipcRenderer.invoke('app:show'), quit:()=>ipcRenderer.invoke('app:quit'),
 listLibrary:()=>ipcRenderer.invoke('library:list'), saveMedia:data=>ipcRenderer.invoke('library:save',data), saveMediaAs:data=>ipcRenderer.invoke('library:save-as',data),
 readMedia:p=>ipcRenderer.invoke('library:read',p), openMedia:p=>ipcRenderer.invoke('library:open',p), revealMedia:p=>ipcRenderer.invoke('library:reveal',p),
 deleteMedia:p=>ipcRenderer.invoke('library:delete',p), openFolder:k=>ipcRenderer.invoke('library:folder',k),
 checkUpdates:()=>ipcRenderer.invoke('update:check'), downloadUpdate:()=>ipcRenderer.invoke('update:download'), installUpdate:()=>ipcRenderer.invoke('update:install'),
 on:(channel,cb)=>{if(['hotkey-toggle','hotkey-replay','hotkey-show','hotkey-screenshot','hotkey-overlay','hotkey-error','update:status','window:maximized','overlay:update'].includes(channel))ipcRenderer.on(channel,(_e,data)=>cb(data));}
});
