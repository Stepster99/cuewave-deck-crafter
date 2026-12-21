/**
 * The only bridge between the page and the desktop shell (contextIsolation is on).
 * Read in the app through src/desktop/bridge.ts.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("webdjDesktop", {
  getVersion: () => ipcRenderer.invoke("desktop:version"),
  getStatus: () => ipcRenderer.invoke("desktop:status"),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check"),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("desktop:status", listener);
    return () => ipcRenderer.removeListener("desktop:status", listener);
  },
});
