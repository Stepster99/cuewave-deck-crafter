import { analyzeBuffer } from "@/audio/analysis";
import { decks } from "@/audio/decks";
import { ctx } from "@/audio/engine";
import { clamp } from "@/audio/math";
import type { DeckId } from "@/controls/defs";
import { askConfirm, log, useStore, type LibSort } from "@/store";
import { addTrack, allTracks, deleteTrack, putTrack, type Track } from "./db";

export function visibleTracks(tracks: Track[], search: string, sort: LibSort): Track[] {
  const q = search.toLowerCase();
  return tracks
    .filter((t) => t.name.toLowerCase().includes(q))
    .sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : sort === "bpm" ? a.bpm - b.bpm : b.added - a.added,
    );
}

const visible = () => {
  const s = useStore.getState();
  return visibleTracks(s.tracks, s.search, s.sort);
};

export async function refreshLibrary() {
  const tracks = await allTracks();
  useStore.setState({ tracks, libReady: true });
  useStore.setState((s) => ({ sel: clamp(s.sel, 0, Math.max(0, visible().length - 1)) }));
}

/** Decode, analyse (worker) and store one audio file. */
export async function addFile(file: File): Promise<Track> {
  log(`Analysiere ${file.name} …`);
  useStore.setState((s) => ({ busy: s.busy + 1 }));
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const a = await analyzeBuffer(buf);
    const t = await addTrack({
      name: file.name.replace(/\.[^.]+$/, ""),
      blob: file,
      bpm: a.bpm,
      grid: a.grid,
      peaks: a.peaks,
      duration: a.duration,
      added: Date.now(),
    });
    log(`Hinzugefügt: ${t.name} (${t.bpm} BPM)`);
    await refreshLibrary();
    return t;
  } finally {
    useStore.setState((s) => ({ busy: s.busy - 1 }));
  }
}

export async function addFiles(files: Iterable<File>) {
  for (const f of files) {
    try {
      await addFile(f);
    } catch {
      log(`Nicht unterstützt: ${f.name}`);
    }
  }
}

export async function removeTrack(t: Track) {
  if (!(await askConfirm(`„${t.name}“ aus der Bibliothek entfernen?`, "Entfernen"))) return;
  await deleteTrack(t.id);
  await refreshLibrary();
  log(`Entfernt: ${t.name}`);
}

/** Loads a track; asks first when the deck is playing. */
export async function loadToDeck(dk: DeckId, t: Track) {
  const d = decks[dk];
  if (d.playing && !(await askConfirm(`Deck ${dk} spielt gerade. Trotzdem laden?`, "Laden"))) return;
  d.loadTrack(t);
  log(`Deck ${dk}: ${t.name}`);
  if (t.grid === undefined) void addGrid(dk, t);
}

/** Tracks from before 1.0.8 have no beat grid yet: work it out once, in the background. */
async function addGrid(dk: DeckId, t: Track) {
  try {
    const a = await analyzeBuffer(await ctx.decodeAudioData(await t.blob.arrayBuffer()));
    const u = { ...t, grid: a.grid };
    await putTrack(u);
    if (decks[dk].title === t.name) decks[dk].grid = a.grid;
    useStore.setState((s) => ({ tracks: s.tracks.map((x) => (x.id === t.id ? u : x)) }));
  } catch {
    /* keep grid 0: SYNC then matches tempo, phase as before */
  }
}

/** Add a file to the library and put it straight on a deck (drag & drop / file picker). */
export async function addAndLoad(dk: DeckId, file: File) {
  try {
    await loadToDeck(dk, await addFile(file));
  } catch {
    log(`Nicht unterstützt: ${file.name}`);
  }
}

/** Browse the library from a controller or the arrow keys. */
export function libMove(d: number) {
  const n = visible().length;
  if (!n) return;
  useStore.setState((s) => ({ sel: clamp(s.sel + d, 0, n - 1) }));
}

export function libLoad(dk: DeckId) {
  const t = visible()[useStore.getState().sel];
  if (t) void loadToDeck(dk, t);
}
