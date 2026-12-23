import { useRef } from "react";
import { decks } from "@/audio/decks";
import type { DeckId } from "@/controls/defs";
import { setXfadeCurve } from "@/controls/actions";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";
import { Fader, Knob } from "./Controls";
import { useFrame } from "./useFrame";

const CURVES = [
  ["soft", "Weich", "Lange, sanfte Überblendung"],
  ["normal", "Normal", "Gleichmäßige Überblendung"],
  ["cut", "Scratch", "Harter Schnitt am Rand, zum Scratchen"],
] as const;

function XfCurve() {
  const cur = useStore((s) => s.xfCurve);
  return (
    <div className="flex flex-col gap-0.5" role="radiogroup" aria-label="Crossfader-Kurve">
      {CURVES.map(([id, label, tip]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={cur === id}
          title={tip}
          onClick={() => setXfadeCurve(id)}
          className={cn(
            "rounded border px-1.5 text-[9px] uppercase leading-4 tracking-wide",
            cur === id
              ? "border-primary bg-primary/20 text-primary"
              : "border-border text-muted-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Vu({ id }: { id: DeckId }) {
  const bar = useRef<HTMLDivElement>(null);
  useFrame(() => {
    if (bar.current) bar.current.style.height = decks[id].level() * 100 + "%";
  });
  return (
    <div
      aria-label={`Pegel Deck ${id}`}
      className="relative h-[108px] w-2 overflow-hidden rounded-sm bg-well"
    >
      <div className="absolute inset-x-0 bottom-0 h-full bg-linear-to-t from-vu-green from-50% via-hot via-75% to-rec opacity-20" />
      <div ref={bar} className="absolute inset-x-0 bottom-0 overflow-hidden" style={{ height: 0 }}>
        <div className="absolute inset-x-0 bottom-0 h-[108px] bg-linear-to-t from-vu-green from-50% via-hot via-75% to-rec" />
      </div>
    </div>
  );
}

function Strip({ id }: { id: DeckId }) {
  return (
    <div className={cn(id === "A" ? "deck-a" : "deck-b", "flex flex-col items-center gap-1")}>
      <span className="text-[10px] font-bold tracking-widest text-deck">CH {id}</span>
      <div className="grid grid-cols-2 gap-x-1.5 gap-y-0.5">
        <Knob id={`${id}.gain`} label="Gain" size={32} />
        <Knob id={`${id}.hi`} label="High" size={32} />
        <Knob id={`${id}.mid`} label="Mid" size={32} />
        <Knob id={`${id}.lo`} label="Low" size={32} />
        <Knob id={`${id}.filter`} label="Filter" size={32} />
        <Knob id={`${id}.echo`} label="Echo" size={32} />
      </div>
      <div className={cn("mt-auto flex items-end gap-1.5", id === "B" && "flex-row-reverse")}>
        <Vu id={id} />
        <Fader id={`${id}.vol`} label={`Vol ${id}`} vertical length={108} />
      </div>
    </div>
  );
}

export function Mixer() {
  return (
    <section
      aria-label="Mixer"
      className="flex min-h-0 flex-col gap-2 rounded-xl bg-card p-2.5 shadow-panel"
    >
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto_1fr] gap-2">
        <Strip id="A" />
        <div className="deck-a flex flex-col items-center gap-1 rounded-lg bg-chassis px-2 py-1.5">
          <span className="text-[10px] font-bold tracking-widest text-muted-foreground">
            MASTER
          </span>
          <Knob id="master" label="Master" size={42} />
          <span className="mt-1 text-[10px] font-bold tracking-widest text-muted-foreground">
            PHONES
          </span>
          <Knob id="cuemix" label="Cue ↔ Mst" size={32} />
          <Knob id="hpvol" label="Level" size={32} />
        </div>
        <Strip id="B" />
      </div>
      <div className="deck-a flex shrink-0 items-center justify-center gap-2 rounded-lg bg-chassis px-2 py-1">
        <Fader id="xfader" label="Crossfader" length={180} />
        <XfCurve />
      </div>
    </section>
  );
}
