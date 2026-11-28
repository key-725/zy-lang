'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('zy', {
  info: () => ipcRenderer.invoke('app:info'),
  openDialog: () => ipcRenderer.invoke('dialog:open'),
  openPath: (p) => ipcRenderer.invoke('file:open-path', p),
  save: (p, content) => ipcRenderer.invoke('file:save', { path: p, content }),
  saveAs: (content, suggested) => ipcRenderer.invoke('dialog:save-as', { content, suggested }),
  chooseCompiler: () => ipcRenderer.invoke('compiler:choose'),
  run: (filePath, mode) => ipcRenderer.invoke('run:start', { filePath, mode }),
  compile: (filePath, mode) => ipcRenderer.invoke('compile:start', { filePath, mode }),
  stop: () => ipcRenderer.invoke('run:stop'),
  setDirty: (v) => ipcRenderer.send('app:dirty', v),
  closeConfirm: () => ipcRenderer.send('app:close-confirm'),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  onChunk: (cb) => ipcRenderer.on('run:chunk', (_e, d) => cb(d)),
  onDone: (cb) => ipcRenderer.on('run:done', (_e, d) => cb(d)),
  onOpenFile: (cb) => ipcRenderer.on('app:open-file', (_e, p) => cb(p)),
  onRequestClose: (cb) => ipcRenderer.on('app:request-close', () => cb()),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onAutorun: (cb) => ipcRenderer.on('app:autorun', () => cb()),
});
