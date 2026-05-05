const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('depot', {
  isElectron: true,
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
});
