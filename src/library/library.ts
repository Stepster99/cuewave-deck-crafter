import { desktopApi } from "@/desktop/bridge";
import { analyzeBuffer } from "@/audio/analysis";
import { decks } from "@/audio/decks";
import { keyOrder } from "@/audio/key";
import { clamp } from "@/audio/math";
import type { DeckId } from "@/controls/defs";
import { askConfirm, log, logSoon, useStore, type LibSort, type UiState } from "@/store";
import {
  addTracks,
  allTracks,
  deleteTracks,
  getWaves,
  putTracks,
  putWaves,
  type Track,
} from "./db";
import { fits, type MatchRef } from "./match";
import { decodeAudio } from "./scan";
import { trackBlob, trackSource } from "./source";

/** Drag & drop type for a library track (value = track id). */
export const TRACK_MIME = "application/x-webdj-track";

/** Is the track in this folder or one of its sub-folders? (null = all tracks) */
export const inFolder = (t: Track, f: string | null) =>
  f === null || (t.folder ?? "") === f || (t.folder ?? "").startsWith(f + "/");

const byName = new Intl.Collator("de", { numeric: true });

export const matchDeck = (s: UiState): DeckId | null => {
  const on = (d: DeckId) => !!s.leds[`${d}.play`];
  const loaded = (d: DeckId) => !!s.deckMeta[d].title;
  if (on("A") && on("B")) return (s.ctl["xfader"] ?? 0.5) <= 0.5 ? "A" : "B";
  return on("A") ? "A" : on("B") ? "B" : loaded("A") ? "A" : loaded("B") ? "B" : null;
};

export function visibleTracks(
  tracks: Track[],
  search: string,
  sort: LibSort,
  folder: string | null = null,
  match: MatchRef | null = null,
): Track[] {
  const q = search.toLowerCase();
  const bpm = (t: Track) => t.bpm || Infinity; // not analysed yet: last
  return tracks
    .filter(
      (t) =>
        inFolder(t, folder) &&
        (!match || fits(t, match)) &&
        (t.name.toLowerCase().includes(q) || (t.folder ?? "").toLowerCase().includes(q)),
    )
    .sort((a, b) =>
      sort === "name"
        ? byName.compare(a.name, b.name)
        : sort === "bpm"
          ? bpm(a) === bpm(b)
            ? 0
            : bpm(a) - bpm(b)
          : sort === "key"
            ? keyOrder(a.key) - keyOrder(b.key) || bpm(a) - bpm(b) || 0
            : b.added - a.added,
    );
}

/** The list as shown. Cached: sorting 10,000 tracks for every step of the browse knob is too slow. */
let shown: { key: unknown[]; rows: Track[] } | null = null;
export const visible = () => {
  const s = useStore.getState();
  const deck = s.match ? matchDeck(s) : null;
  const ref = deck ? s.deckMeta[deck] : null;
  const key = [s.tracks, s.search, s.sort, s.folder, ref?.key, ref?.bpm];
  if (!shown || shown.key.some((k, i) => k !== key[i]))
    shown = { key, rows: visibleTracks(s.tracks, s.search, s.sort, s.folder, ref) };
  return shown.rows;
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

const fileOf = (e: Entry) =>
  new Promise<File | null>((ok) => (e as FileSystemFileEntry).file(ok, () => ok(null))); // unreadable: skip

async function walk(entries: Entry[], folder: string, out: Incoming[]) {
  const files = await Promise.all(
    entries.filter((e) => e.isFile && AUDIO.test(e.name)).map(fileOf),
  );
  for (const file of files) if (file) out.push({ file, folder });
  if (out.length) logSoon(`Ordner wird gelesen … ${out.length} Lieder gefunden`);
  for (const e of entries) {
    if (!e.isDirectory) continue;
    const path = folder ? `${folder}/${e.name}` : e.name;
    // One unreadable sub-folder must not stop the whole import.
    await walk(
      await readAll((e as FileSystemDirectoryEntry).createReader()).catch(() => []),
      path,
      out,
    );
  }
}

/** Everything dropped (files and whole folders with sub-folders), placed under `into`. */
export async function collectDropped(dt: DataTransfer, into = ""): Promise<Incoming[]> {
  const entries = Array.from(dt.items)
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is Entry => !!e);
  const out: Incoming[] = [];
  if (entries.length) await walk(entries, into, out);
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

const keyOf = (folder: string, name: string, size: number | undefined) =>
  `${folder}|${stem(name)}|${size ?? ""}`;

/**
 * Import files. They are only listed here (name, folder, place on the PC), so even 10,000 tracks
 * take seconds; BPM follows in the background (scan.ts), the waveform when a track is first loaded.
 */
export async function importFiles(items: Incoming[]): Promise<Track[]> {
  if (!items.length) {
    log("Keine Audiodateien gefunden");
    return [];
  }
  useStore.setState({ importing: { done: 0, total: items.length } });
  const added: Track[] = [];
  try {
    const { tracks } = useStore.getState();
    const byPath = new Set(tracks.flatMap((t) => (t.path ? [t.path] : [])));
    const byKey = new Map(tracks.map((t) => [keyOf(t.folder ?? "", t.name, t.size), t]));
    const copies = new Map(
      tracks.flatMap((t) =>
        t.blob && !t.path ? [[keyOf("", t.name, t.size ?? t.blob.size), t] as const] : [],
      ),
    );
    const api = desktopApi();
    const fresh: Omit<Track, "id">[] = [];
    const changed: Track[] = [];
    let freed = 0;
    for (const { file, folder } of items) {
      const path = api?.trackPath?.(file) ?? undefined;
      const key = keyOf(folder, file.name, file.size);
      const copyKey = keyOf("", file.name, file.size);
      const copy = path ? copies.get(copyKey) : undefined;
      const same = byKey.get(key);
      if (path && byPath.has(path)) continue;
      if (copy && path) {
        // Stored as a copy by an older version: from now on only the location is kept.
        const { blob: _drop, ...keep } = copy;
        changed.push({ ...keep, path, size: file.size, folder: folder || copy.folder || "" });
        copies.delete(copyKey);
        freed++;
      } else if (same) {
        if (path && same.path) changed.push({ ...same, path }); // the folder has moved on the PC
      } else {
        const t = {
          name: stem(file.name),
          ...(path ? { path } : { blob: file }),
          bpm: 0,
          duration: 0,
          added: Date.now(),
          folder,
          size: file.size,
        };
        fresh.push(t);
        byKey.set(key, { ...t, id: -1 });
      }
      if (path) byPath.add(path);
    }
    if (changed.length) await putTracks(changed);
    const skipped = items.length - fresh.length - changed.length;
    for (let n = 0; n < fresh.length; n += 500) {
      added.push(...(await addTracks(fresh.slice(n, n + 500))));
      useStore.setState({
        importing: { done: skipped + changed.length + added.length, total: items.length },
      });
    }
    await refreshLibrary();
    log(
      [
        `Import fertig: ${added.length} neu`,
        skipped && `${skipped} schon vorhanden`,
        freed && `${freed} Kopien gelöscht`,
        changed.length - freed > 0 && `${changed.length - freed} Speicherorte aktualisiert`,
      ]
        .filter(Boolean)
        .join(", "),
    );
  } catch (err) {
    log(`Import abgebrochen: ${err instanceof Error ? err.message : String(err)}`);
    await refreshLibrary();
  } finally {
    useStore.setState({ importing: null });
  }
  return added;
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
  if (
    !(await askConfirm(
      `Ordner „${path}“ mit ${ts.length} Tracks aus der Bibliothek entfernen? Die Dateien auf dem PC bleiben erhalten.`,
      "Entfernen",
    ))
  )
    return;
  await deleteTracks(ts.map((t) => t.id));
  useStore.setState((s) => ({
    folder: s.folder && inFolder({ folder: s.folder } as Track, path) ? null : s.folder,
  }));
  await refreshLibrary();
  log(`Ordner entfernt: ${path}`);
}

export async function removeTrack(t: Track) {
  if (!(await askConfirm(`„${t.name}“ aus der Bibliothek entfernen?`, "Entfernen"))) return;
  await deleteTracks([t.id]);
  await refreshLibrary();
  log(`Entfernt: ${t.name}`);
}

/** Loads a track; asks first when the deck is playing. */
export async function loadToDeck(dk: DeckId, t: Track) {
  const d = decks[dk];
  if (d.playing && !(await askConfirm(`Deck ${dk} spielt gerade. Trotzdem laden?`, "Laden")))
    return;
  let src: string | Blob;
  let waves: Awaited<ReturnType<typeof getWaves>>;
  try {
    [src, waves] = await Promise.all([trackSource(t), getWaves(t.id)]);
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
    return;
  }
  d.loadTrack({ ...t, ...waves, src });
  log(`Deck ${dk}: ${t.name}`);
  if (!t.bpm || t.grid === undefined || !waves?.detail) void analyseForDeck(dk, t);
}

const updateTrack = async (u: Track) => {
  await putTracks([u]);
  useStore.setState((s) => ({ tracks: s.tracks.map((x) => (x.id === u.id ? u : x)) }));
};

/** Save the deck's cue point and hot cues with its track. */
export async function saveCues(dk: DeckId) {
  const d = decks[dk];
  const t = useStore.getState().tracks.find((x) => x.id === d.trackId);
  if (t) await updateTrack({ ...t, cue: d.cuePt, hot: [...d.hot] });
}

/** Correct the deck's tempo or beat grid by hand; stored with the track. */
export async function setTempo(dk: DeckId, change: { bpm?: number; grid?: number }) {
  const d = decks[dk];
  if (!d.duration) return;
  const bpm = change.bpm ? Math.round(clamp(change.bpm, 40, 250) * 100) / 100 : d.bpm;
  d.setBeat(bpm, change.grid ?? d.grid);
  const t = useStore.getState().tracks.find((x) => x.id === d.trackId);
  d.map = null; // made again with the corrected values
  const one = change.grid !== undefined || t?.one;
  if (t) await updateTrack({ ...t, bpm, grid: d.grid, ...(one ? { one } : {}) });
}

/** Tempo and "1" found by the exact beat detection: keep them with the track. */
export async function saveBeats(dk: DeckId) {
  const d = decks[dk];
  const t = useStore.getState().tracks.find((x) => x.id === d.trackId);
  if (t && d.map && !(t.bpm === d.bpm && t.grid === d.grid))
    await updateTrack({ ...t, bpm: d.bpm, grid: d.grid });
}

/** First time on a deck: work out waveform, beat grid and (if still missing) BPM. The track can already play. */
async function analyseForDeck(dk: DeckId, t: Track) {
  try {
    const a = await analyzeBuffer(await decodeAudio(await trackBlob(t)));
    await putWaves(t.id, a);
    const cur = useStore.getState().tracks.find((x) => x.id === t.id);
    if (!cur) return; // removed meanwhile
    const u = {
      ...cur,
      bpm: cur.bpm || a.bpm,
      key: cur.key ?? a.key,
      grid: cur.grid ?? a.grid,
      duration: a.duration,
    };
    await updateTrack(u);
    const d = decks[dk];
    if (d.trackId === t.id) d.setAnalysis({ ...a, bpm: u.bpm, key: u.key, grid: u.grid });
  } catch {
    log(`„${t.name}“ konnte nicht analysiert werden`);
  }
}

/** Add a file to the library and put it straight on a deck (drag & drop / file picker). */
export async function loadTrackId(dk: DeckId, id: number) {
  const t = useStore.getState().tracks.find((x) => x.id === id);
  if (t) await loadToDeck(dk, t);
}

export async function addAndLoad(dk: DeckId, file: File) {
  if (!isAudio(file)) return log(`Nicht unterstützt: ${file.name}`);
  const path = desktopApi()?.trackPath?.(file);
  const [added] = await importFiles([{ file, folder: "" }]);
  const t =
    added ??
    useStore
      .getState()
      .tracks.find((x) =>
        path ? x.path === path : x.name === stem(file.name) && x.size === file.size,
      );
  if (t) await loadToDeck(dk, t);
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
