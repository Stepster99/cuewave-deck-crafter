/** Persistent track library in IndexedDB (survives restarts). */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export interface Track {
  id: number;
  name: string;
  blob: Blob;
  bpm: number;
  peaks: Float32Array;
  duration: number;
  added: number;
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

export const deleteTrack = async (id: number) => (await db()).delete("tracks", id);
