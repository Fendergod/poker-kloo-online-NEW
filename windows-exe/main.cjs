const { app, BrowserWindow, ipcMain, shell } = require("electron");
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
    maximized: true,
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

  // The game pages contain a browser Fullscreen API button. The desktop shell
  // owns the maximized window state, so hide that button on every page load;
  // mode switching navigates within this same window and keeps it maximized.
  mainWindow.webContents.on("dom-ready", () => {
    mainWindow.webContents.insertCSS("#sp-fs-btn { display: none !important; }").catch(() => {});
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

  mainWindow.once("ready-to-show", () => mainWindow.show());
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

// The HTML pages call these Android bridge methods conditionally.
// Orientation is handled by the desktop window; leaving the app open
// after opening YouTube is intentional on Windows.
app.whenReady().then(async () => {
  await startLocalServer();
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
