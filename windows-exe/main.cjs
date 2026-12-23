const { app, BrowserWindow, ipcMain, shell, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

let mainWindow = null;
let server = null;
let localOrigin = "";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

function startLocalServer() {
  const gameRoot = app.isPackaged ? path.join(process.resourcesPath, "game") : path.resolve(__dirname, "..");

  server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    } catch {
      res.writeHead(400).end("Bad request");
      return;
    }

    if (pathname === "/") pathname = "/offline/index.html";

    const filePath = path.resolve(gameRoot, "." + pathname);
    if (filePath !== gameRoot && !filePath.startsWith(gameRoot + path.sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }

    fs.stat(filePath, (statError, stat) => {
      if (statError || !stat.isFile()) {
        res.writeHead(404).end("Not found");
        return;
      }

      // EXE-only fix: apply the offline leaderboard return behavior to the desktop page selected by offline/index.html,
      // matching the online page's modal stacking behavior. Do not alter source HTML.
      if (pathname === "/offline/tablet.html") {
        fs.readFile(filePath, "utf8", (readError, html) => {
          if (readError) {
            res.writeHead(500).end("Unable to read game page");
            return;
          }
          // Match online mode on the actual desktop page: hide settings while leaderboard is open,
          // then restore settings when the leaderboard is closed (unless a record is opened).
          const leaderboardFlowFix = `<script id="exe-offline-leaderboard-flow-fix">
          (function(){
            let restoreSettingsAfterLeaders = false;
            const originalOpenLeaders = window.openLeaders;
            const originalCloseModal = window.closeModal;
            const originalOpenModal = window.openModal;
            if (typeof originalOpenLeaders === "function" && typeof originalCloseModal === "function") {
              window.openLeaders = function(){
                const settings = document.getElementById("modal-settings");
                if (settings && settings.style.display === "flex") {
                  restoreSettingsAfterLeaders = true;
                  originalCloseModal("modal-settings");
                }
                return originalOpenLeaders.apply(this, arguments);
              };
              window.closeModal = function(id){
                const result = originalCloseModal.apply(this, arguments);
                if (id === "modal-leaders" && restoreSettingsAfterLeaders && !window.__leaderOpeningRecord) {
                  restoreSettingsAfterLeaders = false;
                  if (typeof originalOpenModal === "function") originalOpenModal("modal-settings");
                }
                return result;
              };
            }
          })();
          </script>`;
          // Mirror the online record-opening handler: suppress settings restoration
          // while switching from the leaderboard into a selected leader's game.
          const offlineRecordHandler = 'row.querySelector(".slot-name").onclick=()=>{ closeModal("modal-leaders"); closeModal("modal-settings"); enterLeaderView(it); };';
          const patchedRecordHandler = 'row.querySelector(".slot-name").onclick=()=>{ window.__leaderOpeningRecord=true; try { closeModal("modal-leaders"); closeModal("modal-settings"); enterLeaderView(it); } finally { window.__leaderOpeningRecord=false; } };';
          if (html.split(offlineRecordHandler).length - 1 !== 1) {
            res.writeHead(500).end("Desktop offline leaderboard handler did not match exactly once");
            return;
          }
          html = html.replace(offlineRecordHandler, patchedRecordHandler);
          const patchedHtml = html.includes("</body>")
            ? html.replace("</body>", leaderboardFlowFix + "</body>")
            : html + leaderboardFlowFix;
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": Buffer.byteLength(patchedHtml, "utf8"),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store"
          });
          res.end(patchedHtml);
        });
        return;
      }

      res.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "Content-Length": stat.size,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });

      if (req.method === "HEAD") {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on("error", () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });
  });

  return new Promise((resolve, reject) => {
    const portFile = path.join(app.getPath("userData"), "server-port.txt");
    let preferredPort = 0;
    try {
      preferredPort = Number(fs.readFileSync(portFile, "utf8").trim()) || 0;
    } catch {
      preferredPort = 0;
    }

    const listen = (port) => {
      const onError = (error) => {
        server.removeListener("listening", onListening);
        if (port && error.code === "EADDRINUSE") {
          listen(0);
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        const address = server.address();
        try {
          fs.writeFileSync(portFile, String(address.port), "utf8");
        } catch {
          // A stable port is preferred; the game can still run if saving it fails.
        }
        localOrigin = `http://127.0.0.1:${address.port}`;
        resolve(localOrigin);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    };

    listen(preferredPort);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    fullscreen: true,
    icon: app.isPackaged ? path.join(process.resourcesPath, "dice.ico") : path.join(__dirname, "..", "dice.ico"),
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(localOrigin + "/")) return;
    event.preventDefault();
    if (url.startsWith("https://")) shell.openExternal(url);
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.setFullScreen(true);
    mainWindow.show();
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.loadURL(localOrigin + "/offline/index.html");
}

ipcMain.on("poker-kloo:open-external", (_event, rawUrl) => {
  try {
    const url = new URL(String(rawUrl));
    if (url.protocol === "https:") shell.openExternal(url.toString());
  } catch {
    // Ignore malformed or non-HTTPS URLs.
  }
});

ipcMain.on("poker-kloo:toggle-fullscreen", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
});

ipcMain.on("poker-kloo:exit-app", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  app.quit();
});

// The HTML pages call these Android bridge methods conditionally.
// Orientation is handled by the desktop window; leaving the app open
// after opening YouTube is intentional on Windows.
app.whenReady().then(async () => {
  await startLocalServer();

  // Remove any Service Worker / CacheStorage left by older EXE builds
  // before the first navigation. This prevents stale offline HTML from
  // being served before the renderer can run its own cleanup code.
  await session.defaultSession.clearStorageData({
    storages: ["serviceworkers", "cachestorage"]
  });

  createWindow();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0 && localOrigin) createWindow();
});

app.on("before-quit", () => {
  if (server) server.close();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
