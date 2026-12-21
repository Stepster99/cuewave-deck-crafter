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
 */
const { app, BrowserWindow, dialog, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { createStaticServer, findShell } = require("./static-server.cjs");

const DEV = process.argv.includes("--dev");
// `npm run dev` listens on 8080 (next free port if taken — then set ELECTRON_DEV_URL).
const DEV_URL = process.env.ELECTRON_DEV_URL || "http://localhost:8080";
const ALLOWED = new Set(["midi", "midiSysex", "media", "speaker-selection"]);

// The port fixes the origin, and saved data (library, mappings) belongs to the origin:
// keep the product name unchanged across versions.
app.setName("WebDJ Pro");
const PORT = 20000 + ([...app.getName()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 12000);
const HOST = `127.0.0.1:${PORT}`;
const CLIENT = path.join(__dirname, "..", "dist", "client");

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
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL(DEV ? DEV_URL : `http://${HOST}/`);
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    const own = `${URL.parse(contents.getURL())?.origin}/`;
    if (url === "about:blank" || url.startsWith(own) || url.startsWith(`blob:${own}`)) return { action: "allow" };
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
  if (DEV) return createWindow();
  if (!fs.existsSync(CLIENT) || !findShell(CLIENT)) {
    dialog.showErrorBox(
      app.getName(),
      `Build nicht gefunden.\n\nGesucht: ${path.join(CLIENT, "_shell.html")}\n\nBitte „npm run electron:build“ erneut ausführen.`,
    );
    return app.quit();
  }
  const server = createStaticServer(CLIENT, HOST);
  server.once("error", (error) => {
    dialog.showErrorBox(app.getName(), `Start nicht möglich: Port ${PORT} ist belegt (${error.code}).`);
    app.quit();
  });
  server.listen(PORT, "127.0.0.1", createWindow);
});
