/** Persistent track library in IndexedDB (survives restarts). */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export interface Track {
  id: number;
  name: string;
  /** Copy of the file (browser, and tracks added before 1.1.1). Desktop: missing, see `path`. */
  blob?: Blob;
  /** Where the file lives on the PC (desktop app): only the location is stored. */
  path?: string;
  /** 0 = not analysed yet. */
  bpm: number;
  /** Key in Camelot notation, "8A"; "" = none found, missing = not analysed yet. */
  key?: string;
  /** The file could not be decoded: do not try again. */
  bad?: boolean;
  /** Seconds to the first beat (beat grid); missing in tracks added before 1.0.8. */
  grid?: number;
  /** The grid was set by hand: beat 0 is the "1". */
  one?: boolean;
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

/** Waveforms live in their own store: with thousands of tracks they are far too big to keep in memory. */
export interface Waves {
  peaks: Float32Array;
  /** 100 peaks per second for the zoomed waveform; missing in very old entries. */
  detail?: Float32Array;
}
interface StoredWaves {
  id: number;
  peaks: Uint8Array;
  detail?: Uint8Array;
}
export const packWave = (p: Float32Array) =>
  Uint8Array.from(p, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
export const unpackWave = (p: Uint8Array) => Float32Array.from(p, (v) => v / 255);
const pack = (id: number, w: Waves): StoredWaves => ({
  id,
  peaks: packWave(w.peaks),
  ...(w.detail ? { detail: packWave(w.detail) } : {}),
});

/** Own sample on one of the sampler pads. */
export interface StoredSample {
  slot: number;
  name: string;
  data: ArrayBuffer;
  /** Runs in a loop with the beat instead of once. Missing = decided from its length and tempo. */
  loop?: boolean;
}

interface WebDjDb extends DBSchema {
  tracks: { key: number; value: Track };
  waves: { key: number; value: StoredWaves };
  samples: { key: number; value: StoredSample };
}

let dbp: Promise<IDBPDatabase<WebDjDb>> | null = null;
const db = () =>
  (dbp ??= openDB<WebDjDb>("webdj", 3, {
    async upgrade(d, old, _new, tx) {
      if (old < 1) d.createObjectStore("tracks", { keyPath: "id", autoIncrement: true });
      d.createObjectStore("samples", { keyPath: "slot" });
      if (old >= 2) return;
      d.createObjectStore("waves", { keyPath: "id" });
      if (old < 1) return;
      // Version 1 kept the waveforms inside the tracks: move them out.
      let c = await tx.objectStore("tracks").openCursor();
      while (c) {
        const { peaks, detail, ...t } = c.value as Track & Partial<Waves>;
        if (peaks)
          await tx.objectStore("waves").put(pack(t.id, { peaks, ...(detail ? { detail } : {}) }));
        await c.update(t);
        c = await c.continue();
      }
    },
  }));

export const allTracks = async () => (await db()).getAll("tracks");

/** Adds many tracks in one go; the store assigns the ids. */
export async function addTracks(ts: Omit<Track, "id">[]): Promise<Track[]> {
  const tx = (await db()).transaction("tracks", "readwrite");
  const ids = await Promise.all(ts.map((t) => tx.store.add(t as Track)));
  await tx.done;
  return ts.map((t, i) => ({ ...t, id: ids[i] as number }));
}

export async function putTracks(ts: Track[]) {
  const tx = (await db()).transaction("tracks", "readwrite");
  await Promise.all(ts.map((t) => tx.store.put(t)));
  await tx.done;
}

export async function deleteTracks(ids: number[]) {
  const tx = (await db()).transaction(["tracks", "waves"], "readwrite");
  await Promise.all(
    ids.flatMap((id) => [tx.objectStore("tracks").delete(id), tx.objectStore("waves").delete(id)]),
  );
  await tx.done;
}

export const putWaves = async (id: number, w: Waves) => (await db()).put("waves", pack(id, w));

export async function getWaves(id: number): Promise<Waves | null> {
  const w = await (await db()).get("waves", id);
  return w
    ? { peaks: unpackWave(w.peaks), ...(w.detail ? { detail: unpackWave(w.detail) } : {}) }
    : null;
}

export const allSamples = async () => (await db()).getAll("samples");
export const putSample = async (s: StoredSample) => (await db()).put("samples", s);
export const deleteSample = async (slot: number) => (await db()).delete("samples", slot);
