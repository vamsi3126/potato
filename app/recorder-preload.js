const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("recorder", {
  ready: () => ipcRenderer.invoke("recorder:ready"),
  started: (type) => ipcRenderer.invoke("recorder:started", type),
  chunk: (bytes) => ipcRenderer.invoke("recorder:chunk", bytes),
  stop: () => ipcRenderer.send("recorder:stop"),
  done: (problem) => ipcRenderer.send("recorder:done", problem),
  onStop: (fn) => ipcRenderer.on("recorder:stop", () => fn()),
});
