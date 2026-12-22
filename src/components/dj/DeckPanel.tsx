import { FolderOpen, Headphones, Lock, Pause, Play } from "lucide-react";
import { useRef, useState } from "react";
import { decks } from "@/audio/decks";
import { fmtTime } from "@/audio/math";
import type { DeckId } from "@/controls/defs";
import { addAndLoad } from "@/library/library";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";
import { Fader, Pad } from "./Controls";
import { Jog } from "./Jog";
import { setText, useFrame } from "./useFrame";
import { BeatView } from "./BeatView";
import { Waveform } from "./Waveform";

function Readout({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col rounded-md bg-well px-2.5 py-1 shadow-[inset_0_0_0_1px_oklch(1_0_0/6%)]">
      <span className="text-[9px] font-medium uppercase tracking-widest text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

const num = "font-mono text-lg font-semibold leading-tight tabular-nums";

export function DeckPanel({ id }: { id: DeckId }) {
  const meta = useStore((s) => s.deckMeta[id]);
  const pitch = useStore((s) => s.ctl[`${id}.pitch`] ?? 0);
  const playing = useStore((s) => !!s.leds[`${id}.play`]);
  const dk = decks[id];
  const time = useRef<HTMLSpanElement>(null);
  const remain = useRef<HTMLSpanElement>(null);
  const bpm = useRef<HTMLSpanElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  useFrame(() => {
    setText(time.current, fmtTime(dk.pos()));
    setText(remain.current, "-" + fmtTime(dk.duration - dk.pos()));
    setText(bpm.current, dk.bpm ? (dk.bpm * dk.rate).toFixed(1) : "–");
  });

  return (
    <section
      aria-label={`Deck ${id}`}
      className={cn(
        id === "A" ? "deck-a" : "deck-b",
        "flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-panel transition-colors",
        over ? "border-deck" : "border-transparent",
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) void addAndLoad(id, f);
      }}
    >
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
        <span className="rounded bg-deck px-2 py-0.5 text-xs font-bold tracking-widest text-primary-foreground">
          DECK {id}
        </span>
        <h2 className={cn("truncate text-sm font-semibold", !meta.title && "font-normal text-muted-foreground")}>
          {meta.title || "Kein Track – Datei hierher ziehen"}
        </h2>
        <button
          type="button"
          onClick={() => file.current?.click()}
          className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-secondary px-2 text-xs font-semibold shadow-key hover:border-deck"
        >
          <FolderOpen className="size-3.5" /> Datei laden
        </button>
        <input
          ref={file}
          type="file"
          accept="audio/*"
          hidden
          aria-label={`Audiodatei für Deck ${id}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void addAndLoad(id, f);
            e.target.value = "";
          }}
        />
      </header>

      <BeatView id={id} />
      <Waveform id={id} />

      <div className="flex gap-2">
        <Readout label="Zeit">
          <span ref={time} className={num}>0:00</span>
        </Readout>
        <Readout label="Rest">
          <span ref={remain} className={num}>-0:00</span>
        </Readout>
        <Readout label="BPM">
          <span ref={bpm} className={cn(num, "text-deck")}>–</span>
        </Readout>
        <Readout label="Pitch">
          <span className={num}>
            {(pitch >= 0 ? "+" : "") + pitch.toFixed(1)}%
          </span>
        </Readout>
      </div>

      <div className="flex items-center gap-3">
        <Jog id={id} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Pad id={`${id}.cue`} label={`Cue Deck ${id}`} tone="cue" className="h-14 text-base">
              CUE
            </Pad>
            <Pad id={`${id}.play`} label={`Play/Pause Deck ${id}`} className="h-14">
              {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
            </Pad>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Pad id={`${id}.sync`} label={`Sync Deck ${id}`}>SYNC</Pad>
            <Pad id={`${id}.keylock`} label={`Key-Lock Deck ${id}`} className="gap-1">
              <Lock className="size-3" /> KEY
            </Pad>
            <Pad id={`${id}.pfl`} label={`Vorhören Deck ${id}`} className="gap-1">
              <Headphones className="size-3.5" /> PFL
            </Pad>
            <div className="grid grid-cols-2 gap-2">
              <Pad id={`${id}.nudgeM`} label={`Nudge langsamer Deck ${id}`} className="min-w-0 text-base">−</Pad>
              <Pad id={`${id}.nudgeP`} label={`Nudge schneller Deck ${id}`} className="min-w-0 text-base">+</Pad>
            </div>
          </div>
        </div>
        <Fader id={`${id}.pitch`} label="Pitch ±8%" vertical length={156} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Hot Cues</span>
          {[1, 2, 3, 4].map((n) => (
            <Pad key={n} id={`${id}.hc${n}`} label={`Hot Cue ${n} Deck ${id}`} tone="hot" className="w-10">
              {n}
            </Pad>
          ))}
          <Pad id={`${id}.hcdel`} label={`Hot Cue löschen Deck ${id}`} tone="cue">DEL</Pad>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Loop</span>
          {[1, 4, 8].map((n) => (
            <Pad key={n} id={`${id}.loop${n}`} label={`Loop ${n} Beats Deck ${id}`} className="w-10">
              {n}
            </Pad>
          ))}
          <Pad id={`${id}.loopoff`} label={`Loop beenden Deck ${id}`}>EXIT</Pad>
        </div>
      </div>
    </section>
  );
}
