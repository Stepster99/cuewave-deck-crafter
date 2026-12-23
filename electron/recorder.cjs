/**
 * Mix recording on disk (main process). The page streams encoded bytes while recording, so a
 * crash loses at most the last second. WAV headers are patched every few seconds and on stop.
 * Files go to <Musik>/WebDJ Aufnahmen.
 */
const fs = require("node:fs");
const path = require("node:path");

const sessions = new Map();
let nextId = 1;

function dirFor(app) {
  const dir = path.join(app.getPath("music"), "WebDJ Aufnahmen");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function patchWav(s) {
  if (s.format !== "wav") return;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(Math.min(0xffffffff, 36 + s.bytes), 0);
  fs.writeSync(s.fd, b, 0, 4, 4);
  b.writeUInt32LE(Math.min(0xffffffff, s.bytes), 0);
  fs.writeSync(s.fd, b, 0, 4, 40);
}

const safeName = (n) =>
  String(n)
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 80);

function open(app, format, name, header) {
  if (format !== "wav" && format !== "mp3") throw new Error("Format");
  const file = path.join(dirFor(app), `${safeName(name)}.${format}`);
  const fd = fs.openSync(file, "wx");
  if (header && header.length) fs.writeSync(fd, Buffer.from(header));
  const id = nextId++;
  sessions.set(id, { fd, file, format, bytes: 0, patched: Date.now() });
  return { id, file };
}

function write(id, data) {
  const s = sessions.get(id);
  if (!s) return false;
  const buf = Buffer.from(data);
  fs.writeSync(s.fd, buf);
  if (s.format === "wav") s.bytes += buf.length;
  if (Date.now() - s.patched > 5000) {
    patchWav(s);
    s.patched = Date.now();
  }
  return true;
}

function close(id) {
  const s = sessions.get(id);
  if (!s) return null;
  patchWav(s);
  fs.closeSync(s.fd);
  sessions.delete(id);
  return s.file;
}

function closeAll() {
  for (const id of [...sessions.keys()]) close(id);
}

/** Wires the IPC channels; own(event) restricts them to the app's own page. */
function registerRecorder({ app, ipcMain, shell, own }) {
  ipcMain.handle("rec:open", (e, format, name, header) =>
    own(e) ? open(app, format, name, header) : null,
  );
  ipcMain.handle("rec:write", (e, id, data) => (own(e) ? write(id, data) : false));
  ipcMain.handle("rec:close", (e, id) => (own(e) ? close(id) : null));
  ipcMain.handle("rec:reveal", (e, file) => {
    if (!own(e) || typeof file !== "string" || !file.startsWith(dirFor(app))) return false;
    shell.showItemInFolder(file);
    return true;
  });
  app.on("before-quit", closeAll);
}

module.exports = { registerRecorder, open, write, close, closeAll };
