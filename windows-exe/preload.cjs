const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("PokerKlooDesktop", Object.freeze({ isDesktop: true }));

contextBridge.exposeInMainWorld("Android", Object.freeze({
  openUrl(url) {
    ipcRenderer.send("poker-kloo:open-external", String(url));
  },
  exitApp() {
    // Do not close the desktop game when an external link is opened.
  },
  setOrient() {
    // Desktop layout is responsive and controls its own orientation.
  }
}));
