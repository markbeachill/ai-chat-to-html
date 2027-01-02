const { contextBridge, ipcRenderer } = require('electron');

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
  makeWord: call('word:make'),
  saveFile: call('file:save'),
  openSaved: call('file:openSaved'),
  chooseFolder: call('folder:choose')
});
