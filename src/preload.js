'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['data', 'key', 'opening', 'opened', 'current', 'toast', 'paired'];

contextBridge.exposeInMainWorld('televize', {
  data: () => ipcRenderer.invoke('data'),
  open: (id) => ipcRenderer.invoke('open', id),
  setting: (name) => ipcRenderer.invoke('setting', name),
  on: (channel, fn) => { if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (_e, value) => fn(value)); },
});
