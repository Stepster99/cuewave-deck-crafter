import { useRef } from "react";
import { decks } from "@/audio/decks";
import { chooseHeadphoneOutput, chooseMasterOutput, unlockDevices } from "@/audio/outputs";
import type { DeckId } from "@/controls/defs";
import { setXfadeCurve } from "@/controls/actions";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";
import { Fader, Knob } from "./Controls";
import { Pick } from "./Pick";
import { useFrame } from "./useFrame";

const CURVES = [
  ["soft", "Weich", "Lange, sanfte Überblendung"],
  ["normal", "Normal", "Gleichmäßige Überblendung"],
  ["cut", "Scratch", "Harter Schnitt am Rand, zum Scratchen"],
] as const;

function XfCurve() {
  const cur = useStore((s) => s.xfCurve);
  return (
    <div className="flex flex-col gap-1" role="radiogroup" aria-label="Crossfader-Kurve">
      {CURVES.map(([id, label, tip]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={cur === id}
          title={tip}
          onClick={() => setXfadeCurve(id)}
          className={cn(
            "rounded border px-2 py-0.5 text-[10px] uppercase tracking-wide",
            cur === id ? "border-primary bg-primary/20 text-primary" : "border-border text-muted-foreground",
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
    <div aria-label={`Pegel Deck ${id}`} className="relative h-[140px] w-2.5 overflow-hidden rounded-sm bg-well">
      <div className="absolute inset-x-0 bottom-0 h-full bg-linear-to-t from-vu-green from-50% via-hot via-75% to-rec opacity-20" />
      <div ref={bar} className="absolute inset-x-0 bottom-0 overflow-hidden" style={{ height: 0 }}>
        <div className="absolute inset-x-0 bottom-0 h-[140px] bg-linear-to-t from-vu-green from-50% via-hot via-75% to-rec" />
      </div>
    </div>
  );
}

function Strip({ id }: { id: DeckId }) {
  return (
    <div className={cn(id === "A" ? "deck-a" : "deck-b", "flex flex-col items-center gap-2")}>
      <span className="text-[10px] font-bold tracking-widest text-deck">CH {id}</span>
      <Knob id={`${id}.gain`} label="Gain" />
      <Knob id={`${id}.hi`} label="High" />
      <Knob id={`${id}.mid`} label="Mid" />
      <Knob id={`${id}.lo`} label="Low" />
      <Knob id={`${id}.filter`} label="Filter" />
      <Knob id={`${id}.echo`} label="Echo" />
      <div className={cn("mt-1 flex items-end gap-2", id === "B" && "flex-row-reverse")}>
        <Vu id={id} />
        <Fader id={`${id}.vol`} label={`Vol ${id}`} vertical length={140} />
      </div>
    </div>
  );
}

export function Mixer() {
  const outputs = useStore((s) => s.outputs);
  const outMaster = useStore((s) => s.outMaster);
  const outHp = useStore((s) => s.outHp);
  const devs = outputs.map((o) => ({ value: o.id, label: o.label }));

  return (
    <section aria-label="Mixer" className="flex flex-col gap-3 rounded-xl bg-card p-3 shadow-panel">
      <div className="grid grid-cols-[1fr_minmax(0,1.25fr)_1fr] gap-2">
        <Strip id="A" />
        <div className="deck-a flex flex-col items-center gap-2 rounded-lg bg-chassis px-2 py-2">
          <span className="text-[10px] font-bold tracking-widest text-muted-foreground">MASTER</span>
          <Knob id="master" label="Master" size={48} />
          <span className="mt-1 text-[10px] font-bold tracking-widest text-muted-foreground">KOPFHÖRER</span>
          <Knob id="cuemix" label="Cue ↔ Master" />
          <Knob id="hpvol" label="Lautstärke" />
          <div className="mt-auto flex w-full flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void unlockDevices()}
              className="rounded-md border border-border bg-secondary px-1.5 py-1.5 text-[11px] font-semibold leading-tight shadow-key hover:border-deck"
            >
              Audio-Geräte freigeben
            </button>
            <label className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
              Master-Ausgang
              <Pick
                label="Master-Ausgang"
                value={outMaster}
                onChange={(v) => void chooseMasterOutput(v)}
                options={devs}
                placeholder="Standard"
                className="mt-0.5 h-7 text-[11px] normal-case tracking-normal text-foreground"
              />
            </label>
            <label className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
              Kopfhörer-Ausgang
              <Pick
                label="Kopfhörer-Ausgang"
                value={outHp}
                onChange={(v) => void chooseHeadphoneOutput(v)}
                options={[{ value: "off", label: "– aus –" }, ...devs]}
                className="mt-0.5 h-7 text-[11px] normal-case tracking-normal text-foreground"
              />
            </label>
          </div>
        </div>
        <Strip id="B" />
      </div>
      <div className="deck-a flex items-center justify-center gap-3 rounded-lg bg-chassis py-2">
        <Fader id="xfader" label="Crossfader  A ◂ ▸ B" length={220} />
        <XfCurve />
      </div>
    </section>
  );
}
