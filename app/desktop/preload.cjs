const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("notebook", {
  onProgress: (callback) => {
    const handle = (_event, frame) => callback(frame);
    ipcRenderer.on("chat-progress", handle);
    return () => ipcRenderer.removeListener("chat-progress", handle);
  },
  visitRoom: (contact) =>
    ipcRenderer.invoke("notebook", "visitRoom", { contact }),
  openMap: (place) => ipcRenderer.invoke("notebook", "openMap", place),
  poll: () => ipcRenderer.invoke("notebook", "poll"),
  importPDF: (space) => ipcRenderer.invoke("notebook", "importPDF", { space }),
  previewImage: (id) => ipcRenderer.invoke("notebook", "previewImage", { id }),
  downloadPDF: (id, mime) =>
    ipcRenderer.invoke("notebook", "downloadPDF", { id, mime }),
  exportText: (title, text) =>
    ipcRenderer.invoke("notebook", "exportText", { title, text }),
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
