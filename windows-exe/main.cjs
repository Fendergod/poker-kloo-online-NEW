const { app, BrowserWindow, ipcMain, shell, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

let mainWindow = null;
let server = null;
let localOrigin = "";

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
const desktopFullscreenScript = \`<script id="poker-kloo-desktop-fullscreen">
(function () {
  "use strict";
  var desktop = window.PokerKlooDesktop;
  if (!desktop || !desktop.isDesktop) return;

  function bindDesktopFullscreen() {
    var button = document.getElementById("sp-fs-btn");
    if (button) {
      button.onclick = function (event) {
        if (event) { event.preventDefault(); event.stopPropagation(); }
        desktop.toggleFullscreen();
      };
    }

    var splash = document.getElementById("splash");
    if (!splash || splash.dataset.desktopTapBound === "1") return;
    splash.dataset.desktopTapBound = "1";

    var lastTap = 0;
    var pendingClose = null;
    splash.addEventListener("click", function (event) {
      var target = event.target;
      if (target && target.closest && target.closest("#sp-fs-btn, #sp-mute, #sp-gear, #sp-yt, .sp-btn")) {
        lastTap = 0;
        if (pendingClose) { clearTimeout(pendingClose); pendingClose = null; }
        return;
      }

      var rect = splash.getBoundingClientRect();
      var x = event.clientX, y = event.clientY;
      var inCenter = x >= rect.left + rect.width * 0.25 &&
                     x <= rect.left + rect.width * 0.75 &&
                     y >= rect.top + rect.height * 0.25 &&
                     y <= rect.top + rect.height * 0.65;
      if (!inCenter) {
        lastTap = 0;
        if (pendingClose) { clearTimeout(pendingClose); pendingClose = null; }
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();

      var now = Date.now();
      if (lastTap && now - lastTap <= 360) {
        lastTap = 0;
        if (pendingClose) { clearTimeout(pendingClose); pendingClose = null; }
        desktop.toggleFullscreen();
        return;
      }

      lastTap = now;
      if (pendingClose) clearTimeout(pendingClose);
      pendingClose = setTimeout(function () {
        pendingClose = null;
        lastTap = 0;
        if (typeof window.closeSplash === "function") window.closeSplash();
      }, 360);
    }, true);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindDesktopFullscreen, { once: true });
  } else {
    bindDesktopFullscreen();
  }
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
        localOrigin = \`http://127.0.0.1:\${address.port}\`;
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
