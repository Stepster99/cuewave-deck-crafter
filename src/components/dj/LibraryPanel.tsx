import {
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  Library,
  Loader2,
  Music2,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { keyName, keysMatch } from "@/audio/key";
import { fmtTime } from "@/audio/math";
import {
  collectDropped,
  folderTree,
  fromFolderInput,
  importFiles,
  isAudio,
  loadToDeck,
  moveTrack,
  removeFolder,
  matchDeck,
  removeTrack,
  TRACK_MIME,
  visible,
  type FolderNode,
} from "@/library/library";
import { cn } from "@/lib/utils";
import { useStore, type LibSort } from "@/store";
import { toggleSong, useAuto } from "@/automix/store";
import { ViewTabs } from "./ViewTabs";
import { Pick } from "./Pick";

/** Heights of a row and of the table head in the list (px). */
const ROW = 28;
const HEAD = 24;

const rowBtn =
  "h-6 rounded border border-border bg-secondary px-1.5 text-[11px] font-semibold shadow-key transition-colors";
const headBtn =
  "flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border bg-secondary px-2 text-xs font-semibold shadow-key hover:border-primary";

/** Drop handler for files, whole folders (with sub-folders) and library tracks. */
async function handleDrop(e: DragEvent, into: string) {
  e.preventDefault();
  e.stopPropagation();
  const tid = e.dataTransfer.getData(TRACK_MIME);
  if (tid) return moveTrack(Number(tid), into);
  await importFiles(await collectDropped(e.dataTransfer, into));
}

const toggleOpen = (path: string) =>
  useStore.setState((s) => ({
    openFolders: s.openFolders.includes(path)
      ? s.openFolders.filter((p) => p !== path)
      : [...s.openFolders, path],
  }));

function FolderRow({ node, depth }: { node: FolderNode; depth: number }) {
  const current = useStore((s) => s.folder);
  const open = useStore((s) => s.openFolders.includes(node.path));
  const [over, setOver] = useState(false);
  const active = current === node.path;
  return (
    <li>
      <div
        role="treeitem"
        aria-selected={active}
        aria-expanded={node.children.length ? open : undefined}
        tabIndex={0}
        onClick={() => useStore.setState({ folder: node.path, sel: 0 })}
        onDoubleClick={() => toggleOpen(node.path)}
        onKeyDown={(e) => {
          if (e.key === "Enter") useStore.setState({ folder: node.path, sel: 0 });
          if (e.key === "ArrowRight" && !open) toggleOpen(node.path);
          if (e.key === "ArrowLeft" && open) toggleOpen(node.path);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          void handleDrop(e, node.path);
        }}
        className={cn(
          "group flex h-6 cursor-default items-center gap-1 rounded pr-1 text-xs",
          active
            ? "bg-accent text-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
          over && "outline outline-1 outline-primary",
        )}
        style={{ paddingLeft: 4 + depth * 12 }}
        title={node.path}
      >
        <button
          type="button"
          aria-label={open ? "Zuklappen" : "Aufklappen"}
          onClick={(e) => {
            e.stopPropagation();
            toggleOpen(node.path);
          }}
          className={cn(
            "flex size-4 shrink-0 items-center justify-center",
            !node.children.length && "invisible",
          )}
        >
          <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
        </button>
        {active || open ? (
          <FolderOpen className="size-3.5 shrink-0 text-hot" />
        ) : (
          <Folder className="size-3.5 shrink-0 text-hot" />
        )}
        <span className="min-w-0 flex-1 truncate">{node.name}</span>
        <span className="font-mono text-[10px] text-muted-foreground group-hover:hidden">
          {node.count}
        </span>
        <button
          type="button"
          aria-label={`Ordner ${node.name} entfernen`}
          title="Ordner aus der Bibliothek entfernen"
          onClick={(e) => {
            e.stopPropagation();
            void removeFolder(node.path);
          }}
          className="hidden size-4 shrink-0 items-center justify-center hover:text-destructive group-hover:flex"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
      {open && node.children.length > 0 && (
        <ul role="group">
          {node.children.map((c) => (
            <FolderRow key={c.path} node={c} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function FolderTree() {
  const tracks = useStore((s) => s.tracks);
  const current = useStore((s) => s.folder);
  const tree = useMemo(() => folderTree(tracks), [tracks]);
  const loose = useMemo(() => tracks.filter((t) => !t.folder).length, [tracks]);
  const dir = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const top = (label: string, value: string | null, count: number, icon: React.ReactNode) => (
    <div
      role="treeitem"
      aria-selected={current === value}
      tabIndex={0}
      onClick={() => useStore.setState({ folder: value, sel: 0 })}
      onKeyDown={(e) => e.key === "Enter" && useStore.setState({ folder: value, sel: 0 })}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDrop(e, "")}
      className={cn(
        "flex h-6 cursor-default items-center gap-1.5 rounded px-1.5 text-xs font-semibold",
        current === value
          ? "bg-accent"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      <span className="font-mono text-[10px] font-normal text-muted-foreground">{count}</span>
    </div>
  );

  return (
    <aside
      aria-label="Ordner"
      className={cn(
        "flex min-h-0 flex-col gap-1.5 rounded-md bg-well p-1.5",
        over && "outline outline-1 outline-primary",
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        void handleDrop(e, "");
      }}
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          Ordner
        </span>
        <button
          type="button"
          onClick={() => dir.current?.click()}
          title="Ordner vom PC hinzufügen (mit Unterordnern)"
          className="flex h-5 items-center gap-1 rounded border border-border bg-secondary px-1.5 text-[10px] font-semibold hover:border-primary"
        >
          <FolderInput className="size-3" /> Hinzufügen
        </button>
        <input
          ref={dir}
          type="file"
          hidden
          multiple
          aria-label="Ordner zur Bibliothek hinzufügen"
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => {
            void importFiles(fromFolderInput(e.target.files));
            e.target.value = "";
          }}
        />
      </div>
      <ul role="tree" aria-label="Ordner der Bibliothek" className="min-h-0 flex-1 overflow-y-auto">
        <li>
          {top("Alle Tracks", null, tracks.length, <Library className="size-3.5 shrink-0" />)}
        </li>
        {loose > 0 && tree.length > 0 && (
          <li>{top("Ohne Ordner", "", loose, <Folder className="size-3.5 shrink-0" />)}</li>
        )}
        {tree.map((n) => (
          <FolderRow key={n.path} node={n} depth={0} />
        ))}
        {!tree.length && (
          <li className="px-1.5 pt-2 text-[11px] leading-snug text-muted-foreground">
            Ordner vom PC hierher ziehen – die Unterordner bleiben erhalten.
          </li>
        )}
      </ul>
    </aside>
  );
}

export function LibraryPanel() {
  const tracks = useStore((s) => s.tracks);
  const search = useStore((s) => s.search);
  const sort = useStore((s) => s.sort);
  const sel = useStore((s) => s.sel);
  const folder = useStore((s) => s.folder);
  const scan = useStore((s) => s.scan);
  const importing = useStore((s) => s.importing);
  const ready = useStore((s) => s.libReady);
  const match = useStore((s) => s.match);
  const refDeck = useStore(matchDeck);
  const ref = useStore((s) => (refDeck ? s.deckMeta[refDeck] : null));
  const inMix = useAuto((s) => s.songs);
  const rows = visible();
  const file = useRef<HTMLInputElement>(null);
  // Only the rows in view are drawn, so 10,000 tracks scroll as smoothly as ten.
  const list = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const first = Math.max(0, Math.min(Math.floor(view.top / ROW) - 5, rows.length - 1));
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + 5);
  const [over, setOver] = useState(false);
  const showFolder = useMemo(
    () => folder === null || rows.some((t) => (t.folder ?? "") !== folder),
    [rows, folder],
  );

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const top = sel * ROW;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW + HEAD > el.scrollTop + el.clientHeight)
      el.scrollTop = top + ROW + HEAD - el.clientHeight;
  }, [sel, folder, search, sort]);

  return (
    <section
      aria-label="Bibliothek"
      className="grid min-h-0 flex-1 grid-cols-[210px_minmax(0,1fr)] gap-2 rounded-xl bg-card p-2.5 shadow-panel"
    >
      <FolderTree />
      <div
        className={cn(
          "flex min-h-0 flex-col gap-2",
          over && "rounded-md outline outline-1 outline-primary",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={(e) => {
          setOver(false);
          void handleDrop(e, folder ?? "");
        }}
      >
        <div className="flex shrink-0 items-center gap-2">
          <ViewTabs />
          <h2
            className="max-w-[20%] truncate text-xs font-bold tracking-widest"
            title={folder ?? undefined}
          >
            {folder === null ? "BIBLIOTHEK" : folder === "" ? "OHNE ORDNER" : folder.toUpperCase()}
          </h2>
          <span className="font-mono text-xs text-muted-foreground">{rows.length}</span>
          <input
            type="search"
            value={search}
            onChange={(e) => useStore.setState({ search: e.target.value, sel: 0 })}
            placeholder={folder ? "In diesem Ordner suchen…" : "Titel oder Ordner suchen…"}
            aria-label="Bibliothek durchsuchen"
            className="h-7 min-w-0 flex-1 select-text rounded-md border border-border bg-secondary px-2.5 text-xs outline-hidden placeholder:text-muted-foreground focus:border-primary"
          />
          <Pick
            label="Sortierung"
            value={sort}
            onChange={(v) => useStore.setState({ sort: v as LibSort, sel: 0 })}
            options={[
              { value: "added", label: "Neueste" },
              { value: "name", label: "Name" },
              { value: "bpm", label: "BPM" },
              { value: "key", label: "Tonart" },
            ]}
            className="h-7 w-24"
          />
          <button
            type="button"
            aria-pressed={match}
            onClick={() => useStore.setState({ match: !match, sel: 0 })}
            title="Nur Lieder zeigen, die zum laufenden Deck passen: Tonart harmonisch, Tempo höchstens 8 % entfernt"
            className={cn(headBtn, match && "border-primary bg-primary/20 text-primary")}
          >
            <Music2 className="size-3.5" /> Passend{match && refDeck ? ` zu ${refDeck}` : ""}
          </button>
          {importing && (
            <span
              className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-primary"
              role="status"
            >
              <Loader2 className="size-3.5 animate-spin" /> Import {importing.done}/
              {importing.total}
            </span>
          )}
          {scan && !importing && (
            <span
              className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground"
              title="BPM, Tonart und Länge werden im Hintergrund ermittelt. Während Musik läuft, macht die Analyse Pause."
            >
              {!scan.resting && <Loader2 className="size-3 animate-spin" />}
              Analyse {scan.resting ? "pausiert" : "läuft"}: {scan.left.toLocaleString("de-DE")}
            </span>
          )}
          <button
            type="button"
            onClick={() => file.current?.click()}
            className={cn(headBtn, "border-primary bg-primary text-primary-foreground")}
          >
            <Plus className="size-3.5" />
            Tracks
          </button>
          <input
            ref={file}
            type="file"
            accept="audio/*"
            multiple
            hidden
            aria-label="Tracks zur Bibliothek hinzufügen"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []).filter(isAudio);
              void importFiles(fs.map((f) => ({ file: f, folder: folder ?? "" })));
              e.target.value = "";
            }}
          />
        </div>

        <div
          ref={list}
          onScroll={(e) =>
            setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })
          }
          className="min-h-0 flex-1 overflow-auto rounded-md bg-well"
        >
          <table className="w-full table-fixed border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-chassis text-[9px] uppercase tracking-widest text-muted-foreground">
              <tr style={{ height: HEAD }}>
                <th className="px-2.5 py-1 font-medium">Titel</th>
                {showFolder && <th className="w-[22%] px-2 py-1 font-medium">Ordner</th>}
                <th className="w-14 px-2 py-1 font-medium">BPM</th>
                <th className="w-14 px-2 py-1 font-medium">Tonart</th>
                <th className="w-14 px-2 py-1 font-medium">Länge</th>
                <th className="w-44 px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {first > 0 && <tr aria-hidden style={{ height: first * ROW }} />}
              {rows.slice(first, last).map((t, n) => {
                const i = first + n;
                return (
                  <tr
                    key={t.id}
                    style={{ height: ROW }}
                    aria-selected={i === sel}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(TRACK_MIME, String(t.id));
                      e.dataTransfer.effectAllowed = "copyMove";
                    }}
                    onClick={() => useStore.setState({ sel: i })}
                    onDoubleClick={() => void loadToDeck("A", t)}
                    title="Ziehen: auf ein Deck laden oder in einen Ordner verschieben"
                    className={cn(
                      "cursor-grab border-t border-border/40",
                      i === sel ? "bg-accent" : "hover:bg-muted",
                    )}
                  >
                    <td className="truncate px-2.5 py-1 font-medium">{t.name}</td>
                    {showFolder && (
                      <td className="truncate px-2 py-1 text-muted-foreground">
                        {t.folder || "–"}
                      </td>
                    )}
                    <td className="px-2 py-1 font-mono tabular-nums">
                      {t.bpm ? Math.round(t.bpm * 10) / 10 : t.bad ? "–" : "…"}
                    </td>
                    <td
                      title={
                        t.key
                          ? `${keyName(t.key)}${ref && keysMatch(t.key, ref.key) ? ` – passt zu Deck ${refDeck}` : ""}`
                          : undefined
                      }
                      className={cn(
                        "px-2 py-1 font-mono",
                        ref && keysMatch(t.key, ref.key) && "font-bold text-vu-green",
                      )}
                    >
                      {t.key || (t.key === undefined && !t.bad ? "…" : "–")}
                    </td>
                    <td className="px-2 py-1 font-mono tabular-nums">
                      {t.duration ? fmtTime(t.duration) : t.bad ? "–" : "…"}
                    </td>
                    <td className="px-2 py-0.5">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          aria-pressed={inMix.includes(t.id)}
                          aria-label={`${t.name} zum Auto-Mix`}
                          title="Zum Auto-Mix hinzufügen oder wieder herausnehmen"
                          className={cn(
                            rowBtn,
                            "hover:border-primary",
                            inMix.includes(t.id) && "border-primary bg-primary/20 text-primary",
                          )}
                          onClick={() => toggleSong(t.id)}
                        >
                          {inMix.includes(t.id) ? "✓ Mix" : "+ Mix"}
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.name} auf Deck A laden`}
                          className={cn(rowBtn, "hover:border-deck-a hover:text-deck-a")}
                          onClick={() => void loadToDeck("A", t)}
                        >
                          → A
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.name} auf Deck B laden`}
                          className={cn(rowBtn, "hover:border-deck-b hover:text-deck-b")}
                          onClick={() => void loadToDeck("B", t)}
                        >
                          → B
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.name} löschen`}
                          className={cn(rowBtn, "hover:border-destructive hover:text-destructive")}
                          onClick={() => void removeTrack(t)}
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {last < rows.length && (
                <tr aria-hidden style={{ height: (rows.length - last) * ROW }} />
              )}
              {ready && !rows.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    {tracks.length
                      ? match
                        ? "Kein passendes Lied – „Passend“ ausschalten, um alle zu sehen."
                        : "Keine Treffer."
                      : "Noch keine Tracks – Ordner oder Dateien vom PC hierher ziehen."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
