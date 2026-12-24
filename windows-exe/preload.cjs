const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("PokerKlooDesktop", Object.freeze({
  isDesktop: true,
  toggleFullscreen() { ipcRenderer.send("poker-kloo:toggle-fullscreen"); },
  exitApp() { ipcRenderer.send("poker-kloo:exit-app"); }
}));

contextBridge.exposeInMainWorld("Android", Object.freeze({
  openUrl(url) { ipcRenderer.send("poker-kloo:open-external", String(url)); },
  exitApp() {
    // Opening an external link does not close the Windows application.
  },
  setOrient() {
    // Windows EXE does not lock screen orientation.
  }
}));
