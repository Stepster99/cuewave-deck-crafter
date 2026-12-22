/**
 * The only bridge between the page and the desktop shell (contextIsolation is on).
 * Read in the app through src/desktop/bridge.ts.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("webdjDesktop", {
  getVersion: () => ipcRenderer.invoke("desktop:version"),
  getStatus: () => ipcRenderer.invoke("desktop:status"),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check"),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("desktop:status", listener);
    return () => ipcRenderer.removeListener("desktop:status", listener);
  },
  recOpen: (format, name, header) => ipcRenderer.invoke("rec:open", format, name, header),
  recWrite: (id, data) => ipcRenderer.invoke("rec:write", id, data),
  recClose: (id) => ipcRenderer.invoke("rec:close", id),
  recReveal: (file) => ipcRenderer.invoke("rec:reveal", file),
  trackPath: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },
  trackUrl: (file) => ipcRenderer.invoke("track:url", file),
  trackRead: (file) => ipcRenderer.invoke("track:read", file),
});
