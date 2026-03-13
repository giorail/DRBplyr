'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose a minimal, safe API to the renderer
contextBridge.exposeInMainWorld('drbAPI', {
  /**
   * Returns the base URL of the local media server.
   */
  serverBase: () => 'http://127.0.0.1:13765',

  /**
   * Lists encrypted content files available in the content directory.
   * @returns {Promise<string[]>}
   */
  listContent: () => ipcRenderer.invoke('list-content'),
});
