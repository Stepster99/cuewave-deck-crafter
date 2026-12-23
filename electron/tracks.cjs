/**
 * Library tracks stay where they are on the PC: the library only stores their path and the
 * page streams the file from the app's own local server (static-server.cjs) while it plays.
 * Only files the page asked for through this bridge get an address, and it is unguessable.
 */
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const AUDIO = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|mp4|aif|aiff|webm|wma)$/i;

const TRACK_URL = "/@track/";
const ids = new Map(); // path → id
const paths = new Map(); // id → path

/** Only absolute paths to audio files (by extension) that are regular files. */
async function isTrack(file) {
  if (typeof file !== "string" || !path.isAbsolute(file) || !AUDIO.test(file)) return false;
  try {
    return (await fs.stat(file)).isFile();
  } catch {
    return false; // moved, deleted or drive not connected
  }
}

async function readTrack(file) {
  if (!(await isTrack(file))) return null;
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch {
    return null;
  }
}

/** Address on the local server that streams this file (null if it is gone). */
async function trackUrl(file) {
  if (!(await isTrack(file))) return null;
  let id = ids.get(file);
  if (!id) {
    id = randomUUID();
    ids.set(file, id);
    paths.set(id, file);
  }
  return TRACK_URL + id;
}

/** The file behind a streaming address: undefined = not a track address, null = unknown. */
function trackFile(pathname) {
  return pathname.startsWith(TRACK_URL)
    ? (paths.get(pathname.slice(TRACK_URL.length)) ?? null)
    : undefined;
}

/** `streaming` is off in dev mode, where the local server does not run. */
function registerTracks({ ipcMain, own, streaming }) {
  ipcMain.handle("track:url", (event, file) => (own(event) && streaming ? trackUrl(file) : null));
  ipcMain.handle("track:read", (event, file) => (own(event) ? readTrack(file) : null));
}

module.exports = { registerTracks, readTrack, trackUrl, trackFile };
