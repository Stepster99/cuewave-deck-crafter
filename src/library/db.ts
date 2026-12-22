/** Persistent track library in IndexedDB (survives restarts). */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export interface Track {
  id: number;
  name: string;
  /** Copy of the file (browser, and tracks added before 1.1.1). Desktop: missing, see `path`. */
  blob?: Blob;
  /** Where the file lives on the PC (desktop app): only the location is stored. */
  path?: string;
  bpm: number;
  /** Seconds to the first beat (beat grid); missing in tracks added before 1.0.8. */
  grid?: number;
  peaks: Float32Array;
  /** 100 peaks per second for the zoomed waveform (added in 1.0.9). */
  detail?: Float32Array;
  /** Saved cue point and hot cues (seconds). */
  cue?: number;
  hot?: (number | null)[];
  duration: number;
  added: number;
  /** Folder path inside the library, e.g. "House/Deep" ("" or missing = no folder). */
  folder?: string;
  /** Original file size, to skip duplicates when a folder is imported again. */
  size?: number;
}

interface WebDjDb extends DBSchema {
  tracks: { key: number; value: Track };
}

let dbp: Promise<IDBPDatabase<WebDjDb>> | null = null;
const db = () =>
  (dbp ??= openDB<WebDjDb>("webdj", 1, {
    upgrade(d) {
      d.createObjectStore("tracks", { keyPath: "id", autoIncrement: true });
    },
  }));

export const allTracks = async () => (await db()).getAll("tracks");

export async function addTrack(t: Omit<Track, "id">): Promise<Track> {
  // The store assigns the auto-increment id.
  const id = await (await db()).add("tracks", t as Track);
  return { ...t, id };
}

export const putTrack = async (t: Track) => (await db()).put("tracks", t);

export const deleteTrack = async (id: number) => (await db()).delete("tracks", id);
