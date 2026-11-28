const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("notebook", {
  state: () => ipcRenderer.invoke("notebook", "state"),
  send: (text) => ipcRenderer.invoke("notebook", "send", { text }),
  decide: (id, decision) =>
    ipcRenderer.invoke("notebook", "decide", { id, decision }),
  connect: (port, token) =>
    ipcRenderer.invoke("notebook", "connect", { port, token }),
  openReading: (address) =>
    ipcRenderer.invoke("notebook", "openReading", { address }),
  manage: (fields) => ipcRenderer.invoke("notebook", "manage", fields),
  disconnect: () => ipcRenderer.invoke("notebook", "disconnect"),
});
