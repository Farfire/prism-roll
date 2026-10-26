// Tiny, explicit bridge: save data + a couple of window controls. No Node in the renderer.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('prismHost', {
  readSave: (): Promise<string | null> => ipcRenderer.invoke('save:read'),
  writeSave: (data: string): Promise<boolean> => ipcRenderer.invoke('save:write', data),
  quit: (): Promise<void> => ipcRenderer.invoke('app:quit'),
  toggleFullscreen: (on?: boolean): Promise<boolean> => ipcRenderer.invoke('app:fullscreen', on),
});
