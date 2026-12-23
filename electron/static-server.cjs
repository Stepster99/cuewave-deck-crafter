/**
 * Static file server for the packaged desktop app (plain Node, no Electron APIs).
 * Serves dist/client; every path that is not a file gets the app shell (SPA fallback).
 */
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".webm": "audio/webm",
  ".wma": "audio/x-ms-wma",
};

/** The shell HTML written by the SPA build. */
function findShell(root) {
  return ["_shell.html", "index.html"].map((f) => path.join(root, f)).find((f) => fs.existsSync(f));
}

function resolveFile(root, shell, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = path.join(root, rel);
  if (file !== root && !file.startsWith(root + path.sep)) return null; // outside the build
  if (file !== root && fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  // Unknown path: a missing asset is a 404, anything else is an app route → shell.
  return path.extname(rel) && !rel.endsWith(".html") ? null : shell;
}

function sendFile(req, res, file, cache = "no-cache") {
  const { size } = fs.statSync(file);
  const headers = {
    "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
    "accept-ranges": "bytes",
    "cache-control": cache,
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(size - Number(m[2]), 0);
    end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` }).end();
      return;
    }
    status = 206;
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["content-length"] = String(end - start + 1);
  res.writeHead(status, headers);
  if (req.method === "HEAD" || size === 0) return void res.end();
  const stream = fs.createReadStream(file, { start, end }).on("error", () => res.destroy());
  res.on("close", () => stream.destroy()); // the player skipped ahead or loaded another track
  stream.pipe(res);
}

/**
 * @param {string} root  absolute path of dist/client
 * @param {string} host  expected Host header ("127.0.0.1:PORT"); other hosts get 403
 * @param {(pathname: string) => string | null | undefined} [trackFile]  library track behind an address
 */
function createStaticServer(root, host, trackFile = () => undefined) {
  const shell = findShell(root);
  return http.createServer((req, res) => {
    const site = req.headers["sec-fetch-site"];
    const navigation =
      req.method === "GET" &&
      req.headers["sec-fetch-mode"] === "navigate" &&
      req.headers["sec-fetch-dest"] === "document";
    // Only this app's own window may read from the local server.
    if (
      req.headers.host !== host ||
      (site && site !== "same-origin" && site !== "none" && !navigation)
    )
      return void res.writeHead(403).end();
    if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
    try {
      const { pathname } = new URL(req.url, `http://${host}`);
      const track = trackFile(pathname);
      if (track !== undefined) {
        if (!track || !fs.existsSync(track)) return void res.writeHead(404).end("Not found");
        return sendFile(req, res, track, "no-store");
      }
      const file = resolveFile(root, shell, pathname);
      if (!file) return void res.writeHead(404).end("Not found");
      sendFile(req, res, file);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end(String(error));
    }
  });
}

module.exports = { createStaticServer, findShell };
