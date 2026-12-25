const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("sidebar", {
  state: () => ipcRenderer.invoke("sidebar:state"),
  onState: (fn) => ipcRenderer.on("sidebar:state", (_, state) => fn(state)),
  press: (name) => ipcRenderer.send("sidebar:press", name),
  menu: () => ipcRenderer.send("sidebar:menu"),
  pull: (kind, x, y) => ipcRenderer.send("sidebar:pull", kind, x, y),
  drop: () => ipcRenderer.send("sidebar:drop"),
});
