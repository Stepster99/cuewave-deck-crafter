/**
 * Background analysis: gives every imported track its BPM, beat grid and length without holding up
 * the import. It rests while a deck plays or a mix is recorded, so it can never cost a dropout.
 */
import { analyzeBuffer } from "@/audio/analysis";
import { decks } from "@/audio/decks";
import { useStore } from "@/store";
import { putTracks, type Track } from "./db";
import { id3Size } from "./id3";
import { MissingFile, trackBlob, trackSource, trackStart } from "./source";

/** BPM needs the first 90 s; that is at most 3.6 MB of MP3 (320 kbit/s). */
const MP3_START = 4_000_000;

/** Decodes at 44.1 kHz, the rate of nearly all music: no resampling, and apart from the live audio. */
export const decodeAudio = async (b: Blob) =>
  new OfflineAudioContext(1, 1, 44100).decodeAudioData(await b.arrayBuffer());

/** Track length from the file's header (0 = unknown). */
async function headerDuration(t: Track) {
  const src = await trackSource(t);
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  const el = new Audio();
  try {
    return await new Promise<number>((ok) => {
      const timer = setTimeout(() => ok(0), 5000);
      const end = (d: number) => {
        clearTimeout(timer);
        ok(Number.isFinite(d) ? d : 0);
      };
      el.onloadedmetadata = () => end(el.duration);
      el.onerror = () => end(0);
      el.preload = "metadata";
      el.src = url;
    });
  } finally {
    el.removeAttribute("src");
    el.load();
    if (typeof src !== "string") URL.revokeObjectURL(url);
  }
}

async function quickScan(t: Track): Promise<Partial<Track>> {
  let blob: Blob | null = null;
  let duration = 0;
  if (/\.mp3$/i.test(t.path ?? "")) {
    const tag = id3Size(new Uint8Array(await (await trackStart(t, 10)).blob.arrayBuffer()));
    const s = await trackStart(t, tag + MP3_START);
    if (!s.whole) duration = await headerDuration(t);
    if (s.whole || duration) blob = s.blob; // length unknown: decode everything
  }
  const buf = await decodeAudio(blob ?? (await trackBlob(t)));
  const a = await analyzeBuffer(buf, duration || buf.duration);
  return { bpm: a.bpm, key: a.key, grid: a.grid, duration: a.duration };
}

const SLOTS = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const active = new Set<number>();
const missing = new Set<number>(); // e.g. USB drive not plugged in: next start tries again
const results = new Map<number, Partial<Track>>();

const isPending = (t: Track) =>
  (!t.bpm || t.key === undefined) &&
  !t.bad &&
  !active.has(t.id) &&
  !missing.has(t.id) &&
  !results.has(t.id);
const resting = () => decks.A.playing || decks.B.playing || useStore.getState().recording;

/** Saves finished results together: one library update a second, not one per track. */
async function flush() {
  if (!results.size) return;
  const done = new Map(results);
  const merge = (t: Track) => {
    const r = done.get(t.id);
    if (!r) return t;
    if (!t.bpm) return { ...t, ...r };
    // Has a BPM already (maybe corrected by hand): only fill what is missing.
    return { ...r, ...t, key: t.key ?? r.key ?? "" };
  };
  await putTracks(
    useStore
      .getState()
      .tracks.filter((t) => done.has(t.id))
      .map(merge),
  );
  useStore.setState((s) => ({ tracks: s.tracks.map(merge) }));
  for (const id of done.keys()) results.delete(id);
  for (const d of [decks.A, decks.B]) {
    const key = d.trackId ? done.get(d.trackId)?.key : "";
    if (key && !d.key) {
      d.key = key; // already loaded while its key was still unknown
      d.onChange?.();
    }
  }
}

async function scanOne(t: Track) {
  active.add(t.id);
  try {
    results.set(t.id, await quickScan(t));
  } catch (err) {
    if (err instanceof MissingFile) missing.add(t.id);
    else results.set(t.id, { bad: true });
  } finally {
    active.delete(t.id);
    fill();
  }
}

function fill() {
  if (active.size >= SLOTS || resting() || useStore.getState().importing) return;
  const { tracks, folder } = useStore.getState();
  // The folder you are looking at comes first.
  const inView = (t: Track) =>
    folder === null || t.folder === folder || !!t.folder?.startsWith(folder + "/");
  while (active.size < SLOTS) {
    const next = tracks.find((t) => isPending(t) && inView(t)) ?? tracks.find(isPending);
    if (!next) return;
    void scanOne(next);
  }
}

export function startScanner() {
  let flushing = false;
  setInterval(() => {
    fill();
    if (!flushing) {
      flushing = true;
      void flush()
        .catch(() => {})
        .finally(() => (flushing = false));
    }
    const { tracks, scan } = useStore.getState();
    const left = tracks.reduce((n, t) => n + (isPending(t) || active.has(t.id) ? 1 : 0), 0);
    const next = left ? { left, resting: resting() } : null;
    if (scan?.left !== next?.left || scan?.resting !== next?.resting)
      useStore.setState({ scan: next });
  }, 1000);
}
