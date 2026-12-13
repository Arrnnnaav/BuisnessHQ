const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("businessosDesktop", {
  appVersion: () => ipcRenderer.invoke("businessos:app-version"),
  createBackup: (password, token) => ipcRenderer.invoke("businessos:create-backup", { password, token }),
  restoreBackup: (password, confirmation) => ipcRenderer.invoke("businessos:restore-backup", { password, confirmation }),
});
