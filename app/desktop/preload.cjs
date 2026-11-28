const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("notebook", {
  state: () => ipcRenderer.invoke("notebook", "state"),
  send: (text) => ipcRenderer.invoke("notebook", "send", { text }),
  decide: (id, decision) =>
    ipcRenderer.invoke("notebook", "decide", { id, decision }),
  connect: (port, token) =>
    ipcRenderer.invoke("notebook", "connect", { port, token }),
  disconnect: () => ipcRenderer.invoke("notebook", "disconnect"),
});
