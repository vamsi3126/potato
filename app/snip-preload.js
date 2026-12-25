const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("snip", {
  picture: () => ipcRenderer.invoke("snip:picture"),
  ready: () => ipcRenderer.send("snip:ready"),
  done: (box) => ipcRenderer.send("snip:done", box),
});
