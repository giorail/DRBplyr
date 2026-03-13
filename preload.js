'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drbAPI', {
  /** Returns the base URL of the local media server, e.g. http://127.0.0.1:13765 */
  getMediaURL: () => ipcRenderer.invoke('get-media-url')
});
