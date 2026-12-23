const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pilot", {
  level: (fn) => ipcRenderer.on("potato:level", (_, level) => fn(level)),
  transcript: (fn) =>
    ipcRenderer.on("potato:transcript", (_, text) => fn(text)),
  send: (op, data) => ipcRenderer.invoke("potato:action", op, data),
  watch: (fn) => ipcRenderer.on("potato:event", (_, data) => fn(data)),
});
