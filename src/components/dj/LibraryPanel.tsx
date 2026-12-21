import { Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { fmtTime } from "@/audio/math";
import { addFiles, loadToDeck, removeTrack, visibleTracks } from "@/library/library";
import { cn } from "@/lib/utils";
import { useStore, type LibSort } from "@/store";
import { Pick } from "./Pick";

const rowBtn =
  "h-7 rounded border border-border bg-secondary px-2 text-xs font-semibold shadow-key transition-colors";

export function LibraryPanel() {
  const tracks = useStore((s) => s.tracks);
  const search = useStore((s) => s.search);
  const sort = useStore((s) => s.sort);
  const sel = useStore((s) => s.sel);
  const busy = useStore((s) => s.busy > 0);
  const ready = useStore((s) => s.libReady);
  const rows = useMemo(() => visibleTracks(tracks, search, sort), [tracks, search, sort]);
  const file = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    body.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  return (
    <section
      aria-label="Bibliothek"
      className="mx-2.5 mb-2.5 rounded-xl bg-card p-3 shadow-panel"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex items-center gap-2.5">
        <h2 className="text-sm font-bold tracking-widest">BIBLIOTHEK</h2>
        <span className="font-mono text-xs text-muted-foreground">{tracks.length}</span>
        <input
          type="search"
          value={search}
          onChange={(e) => useStore.setState({ search: e.target.value, sel: 0 })}
          placeholder="Suchen…"
          aria-label="Bibliothek durchsuchen"
          className="h-8 min-w-0 flex-1 select-text rounded-md border border-border bg-secondary px-2.5 text-xs outline-hidden placeholder:text-muted-foreground focus:border-primary"
        />
        <Pick
          label="Sortierung"
          value={sort}
          onChange={(v) => useStore.setState({ sort: v as LibSort, sel: 0 })}
          options={[
            { value: "added", label: "Neueste" },
            { value: "name", label: "Name" },
            { value: "bpm", label: "BPM" },
          ]}
          className="w-28"
        />
        <button
          type="button"
          onClick={() => file.current?.click()}
          className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/85"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          Tracks hinzufügen
        </button>
        <input
          ref={file}
          type="file"
          accept="audio/*"
          multiple
          hidden
          aria-label="Tracks zur Bibliothek hinzufügen"
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      <div className="mt-2.5 max-h-[280px] overflow-auto rounded-md bg-well">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-chassis text-[10px] uppercase tracking-widest text-muted-foreground">
            <tr>
              <th className="px-3 py-1.5 font-medium">Titel</th>
              <th className="w-20 px-3 py-1.5 font-medium">BPM</th>
              <th className="w-20 px-3 py-1.5 font-medium">Länge</th>
              <th className="w-28 px-3 py-1.5 font-medium">Hinzugefügt</th>
              <th className="w-44 px-3 py-1.5" />
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((t, i) => (
              <tr
                key={t.id}
                aria-selected={i === sel}
                onClick={() => useStore.setState({ sel: i })}
                className={cn(
                  "cursor-default border-t border-border/40",
                  i === sel ? "bg-accent" : "hover:bg-muted",
                )}
              >
                <td className="max-w-0 truncate px-3 py-1.5 font-medium">{t.name}</td>
                <td className="px-3 py-1.5 font-mono tabular-nums">{t.bpm}</td>
                <td className="px-3 py-1.5 font-mono tabular-nums">{fmtTime(t.duration)}</td>
                <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">
                  {new Date(t.added).toLocaleDateString("de-DE")}
                </td>
                <td className="px-3 py-1">
                  <div className="flex justify-end gap-1.5">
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
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {ready && !rows.length && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  {tracks.length
                    ? "Keine Treffer."
                    : "Noch keine Tracks – „Tracks hinzufügen“ oder Datei auf ein Deck ziehen."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
