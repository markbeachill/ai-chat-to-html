const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = name => arg => ipcRenderer.invoke(name, arg);

contextBridge.exposeInMainWorld('api', {
  getSettings: call('settings:get'),
  setSettings: call('settings:set'),
  listChats: call('chats:list'),
  loadChat: call('chats:load'),
  saveChat: call('chats:save'),
  deleteChat: call('chats:delete'),
  readClipboard: call('clip:read'),
  writeClipboard: call('clip:write'),
  openFile: call('file:open'),
  readDropped: file => ipcRenderer.invoke('file:read', webUtils.getPathForFile(file)),
  exportTurns: call('export:turns'),
  saveFile: call('file:save'),
  openSaved: call('file:openSaved'),
  chooseFolder: call('folder:choose')
});
