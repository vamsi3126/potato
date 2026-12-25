const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("clips", {
  job: () => ipcRenderer.invoke("clips:job"),
  done: (result) => ipcRenderer.send("clips:done", result),
});
