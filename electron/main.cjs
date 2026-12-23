/**
 * WebDJ Pro — desktop shell. See README.md ("Desktop-App").
 *
 *   npm run dev            (terminal 1: starts the app on http://localhost:8080)
 *   npm run electron:dev   (terminal 2: opens it in an Electron window)
 *   npm run electron:build (builds the app and packages it, output in release/)
 *
 * The packaged app serves the static SPA build (dist/client) over http://127.0.0.1; unknown
 * paths get the shell HTML. No server build runs here. A real http origin (instead of file://)
 * keeps absolute asset URLs, Web MIDI, IndexedDB and the analysis worker working.
 *
 * The installer runs dist/electron/main.cjs: this file bundled with electron-updater by
 * electron/bundle.cjs. Updates come from the GitHub Releases of the repository (updater.cjs).
 */
const { app, BrowserWindow, dialog, ipcMain, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { createStaticServer, findShell } = require("./static-server.cjs");
const { createUpdater } = require("./updater.cjs");

const DEV = process.argv.includes("--dev");
// `npm run dev` listens on 8080 (next free port if taken — then set ELECTRON_DEV_URL).
const DEV_URL = process.env.ELECTRON_DEV_URL || "http://localhost:8080";
const ALLOWED = new Set(["midi", "midiSysex", "media", "speaker-selection"]);

// The port fixes the origin, and saved data (library, mappings) belongs to the origin:
// keep the product name unchanged across versions.
app.setName("WebDJ Pro");
const PORT =
  20000 + ([...app.getName()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 12000);
const HOST = `127.0.0.1:${PORT}`;
// Installed app: this file is dist/electron/main.cjs (bundled). From source: electron/main.cjs.
const BUNDLED = path.basename(path.dirname(__dirname)) === "dist";
const CLIENT = BUNDLED
  ? path.join(__dirname, "..", "client")
  : path.join(__dirname, "..", "dist", "client");
const PRELOAD = path.join(__dirname, "preload.cjs");
const APP_URL = DEV ? DEV_URL : `http://${HOST}/`;

// Update log: <userData>/update.log (Windows: %APPDATA%/WebDJ Pro/update.log).
function updateLog() {
  const file = path.join(app.getPath("userData"), "update.log");
  const write = (level) => (message) => {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.rmSync(file);
      fs.appendFileSync(
        file,
        `${new Date().toISOString()} ${level} ${typeof message === "string" ? message : String(message?.stack ?? message)}\n`,
      );
    } catch {
      /* logging must never stop the app */
    }
  };
  return { info: write("info"), warn: write("warn"), error: write("error"), debug: () => {} };
}

// Updates run only in the installed app. electron-updater is loaded only then.
const UPDATES = !DEV && app.isPackaged;
let updater = null;
function setupUpdater() {
  const log = updateLog();
  let autoUpdater = null;
  if (UPDATES) {
    try {
      ({ autoUpdater } = require("electron-updater"));
    } catch (error) {
      log.error(`electron-updater nicht geladen: ${error.message}`);
    }
  }
  updater = createUpdater({
    autoUpdater,
    dialog,
    log,
    enabled: Boolean(autoUpdater),
    getWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
    send: (status) => {
      for (const win of BrowserWindow.getAllWindows())
        win.webContents.send("desktop:status", status);
    },
  });
  try {
    updater.start();
  } catch (error) {
    log.error(`Updater nicht gestartet: ${error.message}`);
  }
}

// Bridge for the page (electron/preload.cjs). Only the app's own pages may call it.
function own(event) {
  try {
    return new URL(event.senderFrame.url).origin === new URL(APP_URL).origin;
  } catch {
    return false;
  }
}
ipcMain.handle("desktop:version", (event) => (own(event) ? app.getVersion() : ""));
ipcMain.handle("desktop:status", (event) =>
  own(event) && updater ? updater.status() : { state: "disabled" },
);
ipcMain.handle("desktop:check", (event) =>
  own(event) && updater ? updater.check() : { state: "disabled" },
);
require("./recorder.cjs").registerRecorder({ app, ipcMain, shell, own });
require("./tracks.cjs").registerTracks({ ipcMain, own, streaming: !DEV });

function createWindow() {
  // MIDI controllers (incl. SysEx), audio devices and output selection work without a prompt.
  // The check handler covers synchronous checks (requestMIDIAccess, device labels, setSinkId).
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    backgroundColor: "#111318",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: PRELOAD,
      backgroundThrottling: false,
    },
  });
  win.loadURL(APP_URL);
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    const own = `${URL.parse(contents.getURL())?.origin}/`;
    if (url === "about:blank" || url.startsWith(own) || url.startsWith(`blob:${own}`))
      return { action: "allow" };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
});

if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win?.isMinimized()) win.restore();
  win?.focus();
});
app.on("window-all-closed", () => app.quit());
app.whenReady().then(() => {
  setupUpdater();
  if (DEV) return createWindow();
  if (!fs.existsSync(CLIENT) || !findShell(CLIENT)) {
    dialog.showErrorBox(
      app.getName(),
      `Build nicht gefunden.\n\nGesucht: ${path.join(CLIENT, "_shell.html")}\n\nBitte „npm run electron:build“ erneut ausführen.`,
    );
    return app.quit();
  }
  const server = createStaticServer(CLIENT, HOST, require("./tracks.cjs").trackFile);
  server.once("error", (error) => {
    dialog.showErrorBox(
      app.getName(),
      `Start nicht möglich: Port ${PORT} ist belegt (${error.code}).`,
    );
    app.quit();
  });
  server.listen(PORT, "127.0.0.1", createWindow);
});
