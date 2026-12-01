'use strict';
/** Sandboxed Electron preload exposing only Mythseal's narrow desktop save & mirror seam
 * (`window.MythsealDesktop`). Never exposes ipcRenderer, Node APIs or filesystem paths. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('MythsealDesktop', Object.freeze({
  isNativePlatform: () => true,
  platform: process.platform,
  saveFile: options => ipcRenderer.invoke('mythseal:save-file', {
    name: options?.name,
    text: options?.text,
    mime: options?.mime,
  }),
  Filesystem: Object.freeze({
    writeFile: options => ipcRenderer.invoke('mythseal:fs-write', options),
    readFile: options => ipcRenderer.invoke('mythseal:fs-read', options),
    rename: options => ipcRenderer.invoke('mythseal:fs-rename', options),
    readdir: options => ipcRenderer.invoke('mythseal:fs-readdir', options),
  }),
}));
