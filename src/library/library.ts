import { desktopApi } from "@/desktop/bridge";
import { analyzeBuffer } from "@/audio/analysis";
import { decks } from "@/audio/decks";
import { ctx } from "@/audio/engine";
import { clamp } from "@/audio/math";
import type { DeckId } from "@/controls/defs";
import { askConfirm, log, useStore, type LibSort } from "@/store";
import { addTrack, allTracks, deleteTrack, putTrack, type Track } from "./db";

/** Drag & drop type for a library track (value = track id). */
export const TRACK_MIME = "application/x-webdj-track";

/** Is the track in this folder or one of its sub-folders? (null = all tracks) */
export const inFolder = (t: Track, f: string | null) =>
  f === null || (t.folder ?? "") === f || (t.folder ?? "").startsWith(f + "/");

export function visibleTracks(tracks: Track[], search: string, sort: LibSort, folder: string | null = null): Track[] {
  const q = search.toLowerCase();
  return tracks
    .filter((t) => inFolder(t, folder) && (t.name.toLowerCase().includes(q) || (t.folder ?? "").toLowerCase().includes(q)))
    .sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : sort === "bpm" ? a.bpm - b.bpm : b.added - a.added,
    );
}

const visible = () => {
  const s = useStore.getState();
  return visibleTracks(s.tracks, s.search, s.sort, s.folder);
};

export async function refreshLibrary() {
  const tracks = await allTracks();
  useStore.setState({ tracks, libReady: true });
  useStore.setState((s) => ({ sel: clamp(s.sel, 0, Math.max(0, visible().length - 1)) }));
}

export interface FolderNode {
  name: string;
  path: string;
  count: number;
  children: FolderNode[];
}

/** Folder tree from the tracks' folder paths, sorted by name. */
export function folderTree(tracks: Track[]): FolderNode[] {
  const root: FolderNode = { name: "", path: "", count: 0, children: [] };
  for (const t of tracks) {
    if (!t.folder) continue;
    let n = root;
    let path = "";
    for (const part of t.folder.split("/")) {
      path = path ? `${path}/${part}` : part;
      let c = n.children.find((x) => x.name === part);
      if (!c) n.children.push((c = { name: part, path, count: 0, children: [] }));
      c.count++;
      n = c;
    }
  }
  const sort = (ns: FolderNode[]) => {
    ns.sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
    ns.forEach((n) => sort(n.children));
  };
  sort(root.children);
  return root.children;
}

const AUDIO = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|mp4|aif|aiff|webm|wma)$/i;
export const isAudio = (f: File) => AUDIO.test(f.name) || f.type.startsWith("audio/");

export interface Incoming {
  file: File;
  folder: string;
}

type Entry = FileSystemEntry;
const readAll = (r: FileSystemDirectoryReader) =>
  new Promise<Entry[]>((ok, err) => {
    const out: Entry[] = [];
    const next = () =>
      r.readEntries((batch) => {
        if (!batch.length) ok(out);
        else {
          out.push(...batch);
          next();
        }
      }, err);
    next();
  });

async function walk(e: Entry, folder: string, out: Incoming[]) {
  if (e.isFile) {
    const f = await new Promise<File>((ok, err) => (e as FileSystemFileEntry).file(ok, err));
    if (isAudio(f)) out.push({ file: f, folder });
  } else if (e.isDirectory) {
    const path = folder ? `${folder}/${e.name}` : e.name;
    for (const c of await readAll((e as FileSystemDirectoryEntry).createReader())) await walk(c, path, out);
  }
}

/** Everything dropped (files and whole folders with sub-folders), placed under `into`. */
export async function collectDropped(dt: DataTransfer, into = ""): Promise<Incoming[]> {
  const entries = Array.from(dt.items)
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is Entry => !!e);
  const out: Incoming[] = [];
  if (entries.length) for (const e of entries) await walk(e, into, out);
  else for (const f of Array.from(dt.files)) if (isAudio(f)) out.push({ file: f, folder: into });
  return out;
}

/** Files from <input webkitdirectory>: keep their folder structure. */
export const fromFolderInput = (files: FileList | null, into = ""): Incoming[] =>
  Array.from(files ?? [])
    .filter(isAudio)
    .map((f) => {
      const dir = f.webkitRelativePath.split("/").slice(0, -1).join("/");
      return { file: f, folder: [into, dir].filter(Boolean).join("/") };
    });

/** Import many files, skipping ones already in the same folder. Shows progress. */
export async function importFiles(input: Incoming[]) {
  let items = input;
  // Tracks stored as a copy (older versions) become path-only when their file is imported again.
  let freed = 0;
  const api = desktopApi();
  const rest: Incoming[] = [];
  for (const i of items) {
    const path = api?.trackPath?.(i.file);
    const old = path
      ? useStore.getState().tracks.find((t) => t.blob && !t.path && stem(t.name) === stem(i.file.name) && (t.size ?? t.blob.size) === i.file.size)
      : undefined;
    if (old && path) {
      const { blob: _drop, ...keep } = old;
      await putTrack({ ...keep, path, size: i.file.size, folder: i.folder || old.folder || "" });
      freed++;
    } else rest.push(i);
  }
  if (freed) {
    await refreshLibrary();
    log(`${freed} Tracks: Kopie gelöscht, es wird nur noch der Speicherort gemerkt`);
  }
  items = rest;
  const have = new Set(useStore.getState().tracks.map((t) => `${t.folder ?? ""}|${stem(t.name)}|${t.size ?? ""}`));
  const todo = items.filter((i) => !have.has(`${i.folder}|${stem(i.file.name)}|${i.file.size}`));
  const skipped = items.length - todo.length;
  if (!todo.length) {
    if (freed) return;
    log(skipped ? `Schon in der Bibliothek (${skipped})` : "Keine Audiodateien gefunden");
    return;
  }
  let ok = 0;
  useStore.setState({ importing: { done: 0, total: todo.length } });
  try {
    for (const [n, i] of todo.entries()) {
      try {
        await addFile(i.file, i.folder, false);
        ok++;
      } catch {
        log(`Nicht unterstützt: ${i.file.name}`);
      }
      useStore.setState({ importing: { done: n + 1, total: todo.length } });
      if (n % 5 === 4) await refreshLibrary();
    }
  } finally {
    useStore.setState({ importing: null });
    await refreshLibrary();
  }
  log(`Import fertig: ${ok} Tracks${skipped ? `, ${skipped} schon vorhanden` : ""}`);
}

const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/** Move a track into another folder ("" = no folder). */
export async function moveTrack(id: number, folder: string) {
  const t = useStore.getState().tracks.find((x) => x.id === id);
  if (!t || (t.folder ?? "") === folder) return;
  await updateTrack({ ...t, folder });
  log(`„${t.name}“ → ${folder || "ohne Ordner"}`);
}

/** Remove a folder and all tracks in it from the library (the files on the PC stay). */
export async function removeFolder(path: string) {
  const ts = useStore.getState().tracks.filter((t) => inFolder(t, path));
  if (!(await askConfirm(`Ordner „${path}“ mit ${ts.length} Tracks aus der Bibliothek entfernen? Die Dateien auf dem PC bleiben erhalten.`, "Entfernen"))) return;
  for (const t of ts) await deleteTrack(t.id);
  useStore.setState((s) => ({ folder: s.folder && inFolder({ folder: s.folder } as Track, path) ? null : s.folder }));
  await refreshLibrary();
  log(`Ordner entfernt: ${path}`);
}

/** The audio data of a library track: the stored copy, or the file read from its place on the PC. */
export async function trackBlob(t: Track): Promise<Blob> {
  if (t.blob) return t.blob;
  const data = t.path ? await desktopApi()?.trackRead?.(t.path) : null;
  if (!data) throw new Error(`Datei nicht gefunden: ${t.path ?? t.name}`);
  return new Blob([data as BlobPart]);
}

/** Decode, analyse (worker) and store one audio file. */
export async function addFile(file: File, folder = "", refresh = true): Promise<Track> {
  log(`Analysiere ${file.name} …`);
  useStore.setState((s) => ({ busy: s.busy + 1 }));
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const a = await analyzeBuffer(buf);
    const path = desktopApi()?.trackPath?.(file) ?? undefined;
    const t = await addTrack({
      name: file.name.replace(/\.[^.]+$/, ""),
      // Desktop: remember only where the file is; browser: keep a copy.
      ...(path ? { path } : { blob: file }),
      bpm: a.bpm,
      grid: a.grid,
      detail: a.detail,
      peaks: a.peaks,
      duration: a.duration,
      added: Date.now(),
      folder,
      size: file.size,
    });
    log(`Hinzugefügt: ${t.name} (${t.bpm} BPM)`);
    if (refresh) await refreshLibrary();
    return t;
  } finally {
    useStore.setState((s) => ({ busy: s.busy - 1 }));
  }
}

export async function addFiles(files: Iterable<File>, folder = "") {
  await importFiles(Array.from(files).filter(isAudio).map((file) => ({ file, folder })));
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
  let blob: Blob;
  try {
    blob = await trackBlob(t);
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
    return;
  }
  d.loadTrack({ ...t, blob });
  log(`Deck ${dk}: ${t.name}`);
  if (t.grid === undefined || !t.detail) void upgradeTrack(dk, t);
}

const updateTrack = async (u: Track) => {
  await putTrack(u);
  useStore.setState((s) => ({ tracks: s.tracks.map((x) => (x.id === u.id ? u : x)) }));
};

/** Save the deck's cue point and hot cues with its track. */
export async function saveCues(dk: DeckId) {
  const d = decks[dk];
  const t = useStore.getState().tracks.find((x) => x.id === d.trackId);
  if (t) await updateTrack({ ...t, cue: d.cuePt, hot: [...d.hot] });
}

/** Tracks from older versions lack beat grid / zoom waveform: work them out once, in the background. */
async function upgradeTrack(dk: DeckId, t: Track) {
  try {
    const d0 = decks[dk];
    const buf = d0.trackId === t.id && d0.decoded ? await d0.decoded : await ctx.decodeAudioData(await (await trackBlob(t)).arrayBuffer());
    const a = await analyzeBuffer(buf);
    const cur = useStore.getState().tracks.find((x) => x.id === t.id) ?? t;
    const u = { ...cur, grid: cur.grid ?? a.grid, detail: a.detail };
    await updateTrack(u);
    const d = decks[dk];
    if (d.trackId === t.id) {
      d.grid = u.grid;
      d.detail = a.detail;
    }
  } catch {
    /* keep grid 0: SYNC then matches tempo, phase as before */
  }
}

/** Add a file to the library and put it straight on a deck (drag & drop / file picker). */
export async function loadTrackId(dk: DeckId, id: number) {
  const t = useStore.getState().tracks.find((x) => x.id === id);
  if (t) await loadToDeck(dk, t);
}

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
