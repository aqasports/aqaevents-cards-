// The only doors between the app and Windows. Typed in coach-mobile/src/desktop/bridge.ts.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aqaDesktop", {
  secretGet: (key) => ipcRenderer.invoke("secret:get", key),
  secretSet: (key, value) => ipcRenderer.invoke("secret:set", key, value),
  secretDelete: (key) => ipcRenderer.invoke("secret:delete", key),
  files: (kinds, limit, offset) => ipcRenderer.invoke("files", kinds, limit, offset),
  cameraSettings: () => ipcRenderer.invoke("camera-settings"),
});

// Coming back to the window counts as coming back to the app on a phone: the app refreshes itself,
// at most as often as it does there.
window.addEventListener("focus", () => document.dispatchEvent(new Event("visibilitychange")));
