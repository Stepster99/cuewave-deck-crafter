/**
 * Library tracks stay where they are on the PC: the library only stores their path and the
 * page reads the file through this bridge when a track is loaded or analysed.
 */
const fs = require("node:fs/promises");
const path = require("node:path");

const AUDIO = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|mp4|aif|aiff|webm|wma)$/i;

/** Only absolute paths to audio files (by extension) that are regular files. */
async function readTrack(file) {
  if (typeof file !== "string" || !path.isAbsolute(file) || !AUDIO.test(file)) return null;
  try {
    const st = await fs.stat(file);
    if (!st.isFile()) return null;
    return new Uint8Array(await fs.readFile(file));
  } catch {
    return null; // moved, deleted or drive not connected
  }
}

function registerTracks({ ipcMain, own }) {
  ipcMain.handle("track:read", (event, file) => (own(event) ? readTrack(file) : null));
}

module.exports = { registerTracks, readTrack };
