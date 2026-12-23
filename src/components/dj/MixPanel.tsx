import { Dices, FolderPlus, Play, SkipForward, Square, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmtTime } from "@/audio/math";
import { skipAuto, startAuto, stopAuto } from "@/automix/run";
import { MAX_SONGS, setOption, useAuto } from "@/automix/store";
import { orderSongs, suggestSongs, type Energy, type Length } from "@/automix/plan";
import { clearOwnSample, PADS, setOwnSample, setStyle, type PadDef } from "@/beats/engine";
import { useBeats } from "@/beats/store";
import { bassStep, LAYER_LABEL, LAYERS, stepLevel, styleById, STYLES } from "@/beats/styles";
import { press } from "@/controls/actions";
import { selectLearn } from "@/midi/midi";
import { TRACK_MIME, visible } from "@/library/library";
import { cn } from "@/lib/utils";
import { log, useStore } from "@/store";
import { Knob } from "./Controls";
import { ViewTabs } from "./ViewTabs";

const btn =
  "flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-border bg-secondary px-1.5 text-xs font-semibold shadow-key hover:border-primary disabled:pointer-events-none disabled:opacity-40";
const lit = "border-primary bg-primary/20 text-primary";
const head = "text-[10px] font-bold uppercase tracking-widest text-muted-foreground";

const addSongs = (ids: number[]) =>
  useAuto.setState((s) => {
    const songs = [...new Set([...s.songs, ...ids])];
    if (songs.length > MAX_SONGS) log(`Höchstens ${MAX_SONGS} Lieder pro Mix`);
    return { songs: songs.slice(0, MAX_SONGS) };
  });

function Songs() {
  const { songs, running, index } = useAuto();
  const tracks = useStore((s) => s.tracks);
  const folder = useStore((s) => s.folder);
  const active = useRef<HTMLLIElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" }); // newer browsers return a promise here
  }, [index, running]);
  const list = songs.flatMap((id) => tracks.find((t) => t.id === id) ?? []);
  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-1.5 rounded-md bg-well p-2",
        over && "outline outline-1 outline-primary",
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = Number(e.dataTransfer.getData(TRACK_MIME));
        if (id) addSongs([id]);
      }}
    >
      <div className="flex items-center justify-between">
        <span className={head}>1. Lieder wählen</span>
        <span className="font-mono text-[10px] text-muted-foreground">{list.length}</span>
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          className={cn(btn, "flex-1", !running && !list.length && lit)}
          disabled={running}
          title="8 Lieder aus deiner Bibliothek, die gut zusammenpassen"
          onClick={() => {
            const pick = suggestSongs(tracks, 8);
            if (pick.length) useAuto.setState({ songs: pick.map((t) => t.id) });
            else log("Noch keine fertig analysierten Lieder: bitte kurz warten oder selbst wählen");
          }}
        >
          <Dices className="size-3.5" /> Überrasch mich
        </button>
        <button
          type="button"
          className={cn(btn, "flex-1")}
          disabled={running}
          title={`Lieder übernehmen, die gerade in der Bibliothek angezeigt werden (${folder ?? "Alle Tracks"})`}
          onClick={() => {
            const all = visible().filter((t) => !t.bad);
            // Large folders: a chain of matching songs from a random start.
            const some = all.length > MAX_SONGS ? suggestSongs(all, 20) : orderSongs(all);
            addSongs(some.map((t) => t.id));
          }}
        >
          <FolderPlus className="size-3.5" /> Aus Ordner
        </button>
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto" aria-label="Lieder im Mix">
        {list.map((t, i) => (
          <li
            key={t.id}
            ref={running && i === index ? active : undefined}
            className={cn(
              "group flex h-6 items-center gap-1.5 rounded px-1.5 text-xs",
              running && i === index && "bg-accent font-semibold text-primary",
              running && i < index && "opacity-40",
            )}
          >
            <span className="w-4 text-right font-mono text-[10px] text-muted-foreground">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate" title={t.name}>
              {t.name}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {t.bpm ? Math.round(t.bpm) : "…"} {t.key}
            </span>
            {!running && (
              <button
                type="button"
                aria-label={`${t.name} aus dem Mix nehmen`}
                onClick={() => useAuto.setState({ songs: songs.filter((x) => x !== t.id) })}
                className="text-muted-foreground hover:text-destructive"
              >
                <X className="size-3" />
              </button>
            )}
          </li>
        ))}
        {!list.length && (
          <li className="px-1 pt-2 text-[11px] leading-snug text-muted-foreground">
            Auf „Überrasch mich“ klicken oder in der Bibliothek bei einem Lied auf „+ Mix“.
          </li>
        )}
      </ol>
      {!running && list.length > 0 && (
        <button
          type="button"
          onClick={() => useAuto.setState({ songs: [] })}
          className="flex items-center gap-1 self-end text-[10px] text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3" /> Liste leeren
        </button>
      )}
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  cols,
}: {
  label: string;
  value: T;
  options: [T, string, string?][];
  onChange: (v: T) => void;
  cols: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className={head}>{label}</span>
      <div role="radiogroup" aria-label={label} className={cn("grid gap-1", cols)}>
        {options.map(([v, text, title]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={v === value}
            title={title}
            onClick={() => onChange(v)}
            className={cn(btn, "h-6 truncate px-1 text-[11px]", v === value && lit)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Options() {
  const { length, energy, sort, record, running, songs, status, next, mixing } = useAuto();
  const style = useBeats((s) => s.style);
  const check = (key: "sort" | "record", text: string, on: boolean) => (
    <label className="flex items-center gap-1.5 text-[11px]">
      <input
        type="checkbox"
        checked={on}
        disabled={running}
        onChange={(e) => setOption({ [key]: e.target.checked })}
        className="accent-primary"
      />
      {text}
    </label>
  );
  return (
    <div className="flex min-h-0 flex-col gap-2 rounded-md bg-well p-2">
      <Choice
        label="2. Beat-Stil"
        value={style}
        cols="grid-cols-4"
        onChange={setStyle}
        options={[
          ["auto", "Automatisch", "Die App wählt den Stil passend zum Tempo des Lieds"],
          ...STYLES.map((s): [string, string] => [s.id, s.label]),
        ]}
      />
      <Choice<Energy>
        label="3. Beats und Effekte dazu"
        value={energy}
        cols="grid-cols-4"
        onChange={(v) => setOption({ energy: v })}
        options={[
          ["off", "Keine", "Nur die Lieder, sauber gemischt"],
          ["soft", "Dezent", "Leise Hi-Hats und Percussion"],
          ["party", "Party", "Beats in Übergängen und ruhigen Stellen, Riser, Air Horn, Jubel"],
          ["full", "Voll", "Fast durchgehend mit eigenem Beat"],
        ]}
      />
      <Choice<Length>
        label="4. Pro Lied"
        value={length}
        cols="grid-cols-3"
        onChange={(v) => setOption({ length: v })}
        options={[
          ["short", "Hit-Mix (ca. 1 min)", "Nur der stärkste Teil jedes Lieds"],
          ["medium", "Mittel (ca. 2 min)"],
          ["full", "Ganzes Lied"],
        ]}
      />
      <div className="flex gap-4">
        {check("sort", "Reihenfolge automatisch", sort)}
        {check("record", "Mix aufnehmen", record)}
      </div>
      <div className="mt-auto flex gap-1.5">
        {running ? (
          <>
            <button type="button" onClick={stopAuto} className={cn(btn, "h-10 flex-1")}>
              <Square className="size-3.5" /> Stopp
            </button>
            <button
              type="button"
              onClick={skipAuto}
              disabled={mixing || next === null}
              className={cn(btn, "h-10 flex-1")}
            >
              <SkipForward className="size-3.5" /> Nächstes Lied
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void startAuto()}
            disabled={!songs.length}
            className={cn(
              btn,
              "h-10 flex-1 border-primary bg-primary text-sm text-primary-foreground",
            )}
          >
            <Play className="size-4 fill-current" /> Mix starten
          </button>
        )}
      </div>
      <p role="status" className="h-8 text-[11px] leading-tight text-muted-foreground">
        {status}
        {next !== null && (
          <span className="font-mono text-primary"> · Wechsel in {fmtTime(next)}</span>
        )}
      </p>
    </div>
  );
}

const TONE = {
  layer: "border-primary/50 bg-primary/10 text-primary",
  fx: "border-hot/50 bg-hot/10 text-hot",
  own: "border-deck-b/50 bg-deck-b/10 text-deck-b",
};
const TONE_ON = {
  layer: "border-primary bg-primary shadow-[0_0_14px_var(--primary)]",
  fx: "border-hot bg-hot shadow-[0_0_14px_var(--hot)]",
  own: "border-deck-b bg-deck-b shadow-[0_0_14px_var(--deck-b)]",
};

function SamplerPad({ i, def }: { i: number; def: PadDef }) {
  const id = `smp${i + 1}`;
  const on = useStore((s) => !!s.leds[id]);
  const learn = useStore((s) => s.learn);
  const target = useStore((s) => s.learnTarget === id);
  const own = useBeats((s) => (def.own === undefined ? null : s.own[def.own]));
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const empty = def.own !== undefined && !own;
  const label = def.own === undefined ? def.label : (own?.name ?? "Eigenes Sample");
  const kind =
    def.kind === "layer"
      ? "BEAT"
      : def.kind === "fx"
        ? "EFFEKT"
        : own?.loop
          ? `LOOP ${own.bpm}`
          : own
            ? "SAMPLE"
            : "+ LADEN";
  const take = (f: File | undefined) => {
    if (f && def.own !== undefined) void setOwnSample(def.own, f);
  };
  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        data-ctl={id}
        data-sel={target}
        aria-label={label}
        aria-pressed={on}
        title={empty ? "Klicken oder Audiodatei vom PC hierher ziehen" : label}
        onPointerDown={() => {
          if (learn) selectLearn(id);
          else if (!empty) press(id, true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !learn && !empty) press(id, true);
        }}
        onClick={() => empty && !learn && file.current?.click()}
        onDragOver={(e) => {
          if (def.own === undefined) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (def.own === undefined) return;
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files[0]);
        }}
        className={cn(
          "flex size-full flex-col justify-between overflow-hidden rounded-md border px-1.5 py-1 text-left transition-colors",
          on ? cn(TONE_ON[def.kind], "text-primary-foreground") : TONE[def.kind],
          empty && "border-dashed opacity-70",
          over && "outline outline-1 outline-foreground",
        )}
      >
        <span className="text-[9px] font-bold tracking-wider">{kind}</span>
        <span
          className={cn(
            "line-clamp-2 text-[11px] font-semibold leading-tight",
            !on && "text-foreground",
          )}
        >
          {label}
        </span>
      </button>
      {def.own !== undefined && (
        <>
          <input
            ref={file}
            type="file"
            accept="audio/*"
            hidden
            aria-label={`Sample für Pad ${i + 1}`}
            onChange={(e) => {
              take(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {own && (
            <button
              type="button"
              aria-label={`${own.name} vom Pad nehmen`}
              onClick={() => void clearOwnSample(def.own ?? 0)}
              className="absolute right-0.5 top-0.5 hidden rounded bg-black/60 p-0.5 text-foreground hover:text-destructive group-hover:block"
            >
              <X className="size-3" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

const LOCK = {
  none: ["", ""],
  working: ["Takt wird genau vermessen …", "text-hot"],
  ok: ["läuft im Takt mit", "text-vu-green"],
  weak: ["Takt unklar: Beats nur nach Gehör dazu", "text-hot"],
} as const;

function Beats() {
  const { layers, step, bpm, source, lock, current } = useBeats();
  const style = styleById(current) ?? STYLES[0]!;
  const [text, tone] = LOCK[lock];
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-1.5 rounded-md bg-well p-2">
      <div className="flex h-4 items-center gap-2">
        <span className={head}>Pads zum Dazuspielen</span>
        <span className="flex-1" />
        <span className={cn("text-[11px] font-semibold", tone)}>{text}</span>
        <span className="font-mono text-xs font-semibold text-primary">
          {bpm.toFixed(1)} BPM{source && ` · Deck ${source}`}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-8 grid-rows-2 gap-1.5">
          {PADS.map((p, i) => (
            <SamplerPad key={i} i={i} def={p} />
          ))}
        </div>
        <div className="flex w-14 flex-col items-center justify-center">
          <Knob id="smpvol" label="Beats" size={40} />
        </div>
      </div>
      <div className="flex flex-col gap-1" aria-label={`Beat ${style.label}`}>
        {LAYERS.map((l) => (
          <div
            key={l}
            className={cn("flex h-3.5 items-center gap-[3px]", !layers[l] && "opacity-30")}
          >
            <span className="w-16 truncate text-[10px] font-semibold">{LAYER_LABEL[l]}</span>
            {Array.from({ length: 16 }, (_, s) => {
              const v =
                l === "bass"
                  ? bassStep(style.bass, s) === null
                    ? 0
                    : 1
                  : Math.max(...style.layers[l].map(([, p]) => stepLevel(p, s)));
              const now = s === step;
              return (
                <i
                  key={s}
                  className={cn(
                    "h-full flex-1 rounded-sm",
                    s && s % 4 === 0 && "ml-1",
                    v
                      ? now && layers[l]
                        ? "bg-foreground"
                        : "bg-primary"
                      : now
                        ? "bg-accent"
                        : "bg-secondary",
                  )}
                  style={v && !(now && layers[l]) ? { opacity: 0.35 + 0.65 * v } : undefined}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Choose songs and a style, press start and watch: auto mix, beats and sampler pads. */
export function MixPanel() {
  return (
    <section
      aria-label="Auto-Mix und Beats"
      className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl bg-card p-2.5 shadow-panel"
    >
      <ViewTabs />
      <div className="grid min-h-0 flex-1 grid-cols-[280px_380px_minmax(0,1fr)] gap-2">
        <Songs />
        <Options />
        <Beats />
      </div>
    </section>
  );
}
