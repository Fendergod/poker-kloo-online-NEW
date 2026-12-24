const { app, BrowserWindow, ipcMain, shell, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

let mainWindow = null;
let server = null;
        localOrigin = "http://127.0.0.1:" + address.port;

const mimeTypes = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ttf": "font/ttf",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ico": "image/x-icon"
};

// Desktop-only behavior is injected at delivery time. Current game HTML files
// remain unchanged in the repository and in the packaged game resources.
const desktopFullscreenScript = String.raw\`<style id="poker-kloo-desktop-splash-style">
html.poker-kloo-desktop #sp-fs-btn {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#sp-exit-btn {
  position: absolute;
  top: 2.2%;
  right: 2.5%;
  width: clamp(42px, 6vh, 60px);
  height: clamp(42px, 6vh, 60px);
  padding: 0;
  appearance: none;
  background: rgba(15,15,15,0.78);
  border: 2.5px solid rgba(245,215,127,0.88);
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 950;
}
</style>
<script id="poker-kloo-desktop-splash-controls">
(function () {
  const desktop = window.PokerKlooDesktop;
  const splash = document.getElementById("splash");
  if (!desktop || !desktop.isDesktop || !splash) return;

  // Electron owns splash input: disable the page's legacy single-click handler.
  document.documentElement.classList.add("poker-kloo-desktop");
  splash.onclick = null;
  splash.removeAttribute("onclick");

  // The browser fullscreen control is not used in the Windows application.
  document.getElementById("sp-fs-btn")?.remove();

  if (!document.getElementById("sp-exit-btn")) {
    const btn = document.createElement("button");
    btn.id = "sp-exit-btn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Выход из игры");
    btn.title = "Выход";
    btn.innerHTML = '<svg width="62%" height="62%" viewBox="0 0 24 24" fill="none" stroke="#F5D77F" stroke-width="2.4" stroke-linecap="round"><path d="M6 6L18 18M18 6L6 18"/></svg>';
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      desktop.exitApp();
    });
    splash.appendChild(btn);
  }

  let lastCenterTap = 0;
  splash.addEventListener("click", function (event) {
    if (event.target.closest("#sp-yt, #sp-mute, #sp-gear, #sp-exit-btn, .sp-btn")) {
      lastCenterTap = 0;
      return;
    }

    // Suppress the original handler so the first tap cannot enter the game.
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const width = window.innerWidth;
    const height = window.innerHeight;
    const x = event.clientX;
    const y = event.clientY;
    const inCenter = x >= width * 0.25 && x <= width * 0.75 &&
                     y >= height * 0.25 && y <= height * 0.65;

    if (inCenter) {
      const now = Date.now();
      if (now - lastCenterTap <= 360) {
        lastCenterTap = 0;
        desktop.toggleFullscreen();
      } else {
        lastCenterTap = now;
      }
      return;
    }

    lastCenterTap = 0;
    const hint = document.getElementById("splash-hint");
    if (!hint) return;
    const rect = hint.getBoundingClientRect();
    const padding = Math.max(24, height * 0.055);
    const inEntryBand = y >= rect.top - padding && y <= rect.bottom + padding;
    if (!inEntryBand) return;

    if (location.pathname.indexOf("/online/") !== -1) {
      if (typeof window.openLobby === "function") window.openLobby();
      else if (typeof window.closeSplash === "function") window.closeSplash();
    } else if (typeof window.closeSplash === "function") {
      window.closeSplash();
    }
  }, true);
})();
</script>\`;

function startLocalServer() {
  const gameRoot = app.isPackaged ? path.join(process.resourcesPath, "game") : path.resolve(__dirname, "..");
  server = http.createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Allow": "GET, HEAD" }).end("Method not allowed");
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
    catch { res.writeHead(400).end("Bad request"); return; }
    if (pathname === "/") pathname = "/offline/index.html";

    const filePath = path.resolve(gameRoot, "." + pathname);
    if (filePath !== gameRoot && !filePath.startsWith(gameRoot + path.sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }

    fs.stat(filePath, (statError, stat) => {
      if (statError || !stat.isFile()) { res.writeHead(404).end("Not found"); return; }

      const sendHtml = (body) => {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": Buffer.byteLength(body, "utf8"),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store"
        });
        if (req.method === "HEAD") res.end(); else res.end(body);
      };

      if (pathname === "/offline/tablet.html" || pathname === "/online/tablet.html") {
        fs.readFile(filePath, "utf8", (readError, html) => {
          if (readError) { res.writeHead(500).end("Unable to read game page"); return; }
          if (html.includes('id="poker-kloo-desktop-fullscreen"')) { sendHtml(html); return; }
          const patched = html.includes("</body>")
            ? html.replace("</body>", desktopFullscreenScript + "</body>")
            : html + desktopFullscreenScript;
          sendHtml(patched);
        });
        return;
      }

      res.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "Content-Length": stat.size,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      if (req.method === "HEAD") { res.end(); return; }
      const stream = fs.createReadStream(filePath);
      stream.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
      stream.pipe(res);
    });
  });

  return new Promise((resolve, reject) => {
    const portFile = path.join(app.getPath("userData"), "server-port.txt");
    let preferredPort = 0;
    try { preferredPort = Number(fs.readFileSync(portFile, "utf8").trim()) || 0; } catch {}
    const listen = (port) => {
      const onError = (error) => {
        server.removeListener("listening", onListening);
        if (port && error.code === "EADDRINUSE") { listen(0); return; }
        reject(error);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        const address = server.address();
        try { fs.writeFileSync(portFile, String(address.port), "utf8"); } catch {}
        localOrigin = "http://127.0.0.1:" + address.port;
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
    width: 1440, height: 900, fullscreen: true,
    icon: app.isPackaged ? path.join(process.resourcesPath, "dice.ico") : path.join(__dirname, "..", "dice.ico"),
    minWidth: 960, minHeight: 640, show: false, autoHideMenuBar: true,
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true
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
    if (!mainWindow || mainWindow.isDestroyed()) return;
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
  } catch {}
});
ipcMain.on("poker-kloo:toggle-fullscreen", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
});
ipcMain.on("poker-kloo:exit-app", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  app.quit();
});

// Shared Android bridge methods remain no-op for orientation on Windows.
app.whenReady().then(async () => {
  await startLocalServer();
  await session.defaultSession.clearStorageData({ storages: ["serviceworkers", "cachestorage"] });
  createWindow();
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0 && localOrigin) createWindow();
});
app.on("before-quit", () => { if (server) server.close(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
