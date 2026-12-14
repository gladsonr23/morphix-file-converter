import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { MorphixApi } from '../shared/contracts';

const api: MorphixApi = {
  getPathForFile: (file) => webUtils.getPathForFile(file),
  setWidgetExpanded: (expanded, size) => ipcRenderer.invoke('widget:set-expanded', expanded, size),
  moveWidgetBy: (deltaX, deltaY) => ipcRenderer.send('widget:move-by', deltaX, deltaY),
  openMainWindow: () => ipcRenderer.invoke('widget:open-main'),
  convert: (request) => ipcRenderer.invoke('conversion:run', request),
  getHistory: () => ipcRenderer.invoke('history:get'),
  deleteHistoryEntry: (id) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  onHistoryChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('history:changed', listener);
    return () => ipcRenderer.removeListener('history:changed', listener);
  },
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings) => ipcRenderer.invoke('settings:update', settings),
  chooseOutputFolder: () => ipcRenderer.invoke('settings:choose-output-folder'),
  openFile: (path) => ipcRenderer.invoke('file:open', path),
  showInFolder: (path) => ipcRenderer.invoke('file:show-in-folder', path),
};

contextBridge.exposeInMainWorld('morphix', api);
