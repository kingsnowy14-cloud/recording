const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rec', {
  sources: () => ipcRenderer.invoke('capture:sources'),
  source: id => ipcRenderer.invoke('capture:source', id),
  setHotkeys: keys => ipcRenderer.invoke('hotkeys:set', keys),
  minimize: () => ipcRenderer.invoke('app:minimize'),
  hide: () => ipcRenderer.invoke('app:hide'),
  show: () => ipcRenderer.invoke('app:show'),
  quit: () => ipcRenderer.invoke('app:quit'),
  on: (channel, callback) => {
    const allowed = ['hotkey-toggle', 'hotkey-replay', 'hotkey-show', 'hotkey-error'];
    if (allowed.includes(channel)) ipcRenderer.on(channel, (_event, data) => callback(data));
  }
});