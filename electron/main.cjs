/**
 * WebDJ Pro — desktop shell.
 *
 *   npm run dev            (terminal 1: starts the app on http://localhost:5173)
 *   npm run electron:dev   (terminal 2: opens it in an Electron window)
 *   npm run electron:build (builds the app and packages it for the current system)
 *
 * The packaged app serves the build from dist/ over http://127.0.0.1. The build has no
 * dist/index.html (pages are rendered by dist/server), and Web MIDI, IndexedDB and the audio
 * worker need a real http origin, so loading a file:// page would stay blank.
 */
const { app, BrowserWindow, dialog, net, session, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { Readable, pipeline } = require("node:stream");
const { pathToFileURL } = require("node:url");

const DEV = process.argv.includes("--dev");
const DEV_URL = process.env.ELECTRON_DEV_URL || "http://localhost:5173";
const ALLOWED = new Set(["midi", "midiSysex", "media"]);

// The port fixes the origin, and saved data (library, mappings) belongs to the origin:
// keep the product name unchanged across versions.
app.setName("WebDJ Pro");
const PORT = 20000 + ([...app.getName()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 12000);
const HOST = `127.0.0.1:${PORT}`;
const DIST = [path.join(__dirname, "..", "dist"), path.join(__dirname, "dist")].find((d) => fs.existsSync(d)) ?? "";
const SERVER = ["index.mjs", "index.js"].map((f) => path.join(DIST, "server", f)).find((f) => fs.existsSync(f));
const CLIENT = SERVER ? path.join(DIST, "client") : DIST;

async function fileResponse(file, range) {
  const { size } = fs.statSync(file);
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range ?? "") ?? [];
  const start = from ? Number(from) : Math.max(size - Number(to || size), 0);
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  const partial = Boolean(from || to) && start <= end;
  const response = await net.fetch(
    pathToFileURL(file).href,
    partial ? { headers: { range: `bytes=${start}-${end}` } } : undefined,
  );
  const type = response.headers.get("content-type") ?? "application/octet-stream";
  const headers = { "content-type": type, "accept-ranges": "bytes", "content-length": String(partial ? end - start + 1 : size) };
  if (partial) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  return new Response(response.body, { status: partial ? 206 : 200, headers });
}

let appServer;
async function respond(req) {
  const url = new URL(req.url, `http://${HOST}`);
  const file = path.join(CLIENT, decodeURIComponent(url.pathname));
  if (file.startsWith(CLIENT + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return fileResponse(file, req.headers.range);
  }
  if (!SERVER) return fileResponse(path.join(CLIENT, "index.html"));
  appServer ??= (await import(pathToFileURL(SERVER).href)).default;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) headers.set(name, String(value));
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(url, { method: req.method, headers, body });
  const response = await appServer.fetch(request, {}, { waitUntil() {}, passThroughOnException() {} });
  const responseHeaders = new Headers(response.headers);
  for (const name of ["content-encoding", "content-length", "transfer-encoding"]) responseHeaders.delete(name);
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}

const server = http.createServer(async (req, res) => {
  const site = req.headers["sec-fetch-site"];
  const navigation =
    req.method === "GET" && req.headers["sec-fetch-mode"] === "navigate" && req.headers["sec-fetch-dest"] === "document";
  if (req.headers.host !== HOST || (site && site !== "same-origin" && site !== "none" && !navigation))
    return res.writeHead(403).end();
  try {
    const response = await respond(req);
    const headers = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) headers["set-cookie"] = cookies;
    res.writeHead(response.status, headers);
    if (response.body) pipeline(Readable.fromWeb(response.body), res, () => {});
    else res.end();
  } catch (error) {
    console.error(error);
    res.writeHead(500).end(String(error));
  }
});

function createWindow() {
  // MIDI controllers (incl. SysEx) and audio devices are allowed without a prompt.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));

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
  if (!DIST) {
    dialog.showErrorBox(app.getName(), "Build nicht gefunden. Bitte zuerst „npm run build“ ausführen.");
    return app.quit();
  }
  server.once("error", (error) => {
    dialog.showErrorBox(app.getName(), `Start nicht möglich: Port ${PORT} ist belegt (${error.code}).`);
    app.quit();
  });
  server.listen(PORT, "127.0.0.1", createWindow);
});
