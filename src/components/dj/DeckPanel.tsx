import { FolderOpen, Headphones, Lock, Pause, Play } from "lucide-react";
import { useRef, useState } from "react";
import { decks } from "@/audio/decks";
import { keyName } from "@/audio/key";
import { fmtTime } from "@/audio/math";
import type { DeckId } from "@/controls/defs";
import { addAndLoad, loadTrackId, TRACK_MIME } from "@/library/library";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";
import { Fader, Pad } from "./Controls";
import { Jog } from "./Jog";
import { setText, useFrame } from "./useFrame";
import { BeatView } from "./BeatView";
import { TempoMenu } from "./TempoMenu";
import { Waveform } from "./Waveform";

const num = "shrink-0 font-mono text-sm font-semibold tabular-nums";

export function DeckPanel({ id }: { id: DeckId }) {
  const meta = useStore((s) => s.deckMeta[id]);
  const pitch = useStore((s) => s.ctl[`${id}.pitch`] ?? 0);
  const range = useStore((s) => s.pitchRange);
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
        "flex min-h-0 min-w-0 flex-col gap-2 rounded-xl border bg-card p-2.5 shadow-panel transition-colors",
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
        const tid = e.dataTransfer.getData(TRACK_MIME);
        if (tid) return void loadTrackId(id, Number(tid));
        const f = e.dataTransfer.files[0];
        if (f) void addAndLoad(id, f);
      }}
    >
      <header className="flex h-7 shrink-0 items-center gap-2">
        <span className="rounded bg-deck px-1.5 py-0.5 text-[11px] font-bold tracking-widest text-primary-foreground">
          {id}
        </span>
        <h2
          className={cn(
            "min-w-0 flex-1 truncate text-sm font-semibold",
            !meta.title && "font-normal text-muted-foreground",
          )}
          title={meta.title}
        >
          {meta.title || "Kein Track – Track oder Datei hierher ziehen"}
        </h2>
        <span ref={time} className={num} title="Zeit">
          0:00
        </span>
        <span ref={remain} className={cn(num, "text-muted-foreground")} title="Restzeit">
          -0:00
        </span>
        <TempoMenu id={id}>
          <span ref={bpm} className={cn(num, "text-deck")}>
            –
          </span>
        </TempoMenu>
        {meta.key && (
          <span className={num} title={`Tonart: ${keyName(meta.key)}`} data-testid={`key-${id}`}>
            {meta.key}
          </span>
        )}
        <span className={cn(num, "w-14 text-right text-muted-foreground")} title="Pitch">
          {(pitch >= 0 ? "+" : "") + pitch.toFixed(1)}%
        </span>
        <button
          type="button"
          onClick={() => file.current?.click()}
          title="Datei laden"
          aria-label={`Datei in Deck ${id} laden`}
          className="flex size-7 items-center justify-center rounded-md border border-border bg-secondary shadow-key hover:border-deck"
        >
          <FolderOpen className="size-3.5" />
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

      <div className="flex shrink-0 items-center gap-2.5">
        <Jog id={id} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Pad id={`${id}.cue`} label={`Cue Deck ${id}`} tone="cue" className="h-11 text-base">
              CUE
            </Pad>
            <Pad id={`${id}.play`} label={`Play/Pause Deck ${id}`} className="h-11">
              {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
            </Pad>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Pad id={`${id}.sync`} label={`Sync Deck ${id}`}>
              SYNC
            </Pad>
            <Pad id={`${id}.keylock`} label={`Key-Lock Deck ${id}`} className="gap-1">
              <Lock className="size-3" /> KEY
            </Pad>
            <Pad id={`${id}.pfl`} label={`Vorhören Deck ${id}`} className="gap-1">
              <Headphones className="size-3.5" /> PFL
            </Pad>
            <div className="grid grid-cols-2 gap-2">
              <Pad
                id={`${id}.nudgeM`}
                label={`Nudge langsamer Deck ${id}`}
                className="min-w-0 text-base"
              >
                −
              </Pad>
              <Pad
                id={`${id}.nudgeP`}
                label={`Nudge schneller Deck ${id}`}
                className="min-w-0 text-base"
              >
                +
              </Pad>
            </div>
          </div>
        </div>
        <Fader id={`${id}.pitch`} label={`Pitch ±${range}%`} vertical length={112} />
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="mr-0.5 text-[9px] font-medium uppercase tracking-widest text-muted-foreground">
            Cues
          </span>
          {[1, 2, 3, 4].map((n) => (
            <Pad
              key={n}
              id={`${id}.hc${n}`}
              label={`Hot Cue ${n} Deck ${id}`}
              tone="hot"
              className="w-9"
            >
              {n}
            </Pad>
          ))}
          <Pad id={`${id}.hcdel`} label={`Hot Cue löschen Deck ${id}`} tone="cue">
            DEL
          </Pad>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="mr-0.5 text-[9px] font-medium uppercase tracking-widest text-muted-foreground">
            Loop
          </span>
          {[1, 4, 8].map((n) => (
            <Pad
              key={n}
              id={`${id}.loop${n}`}
              label={`Loop ${n} Beats Deck ${id}`}
              className="w-10"
            >
              {n}
            </Pad>
          ))}
          <Pad id={`${id}.loopoff`} label={`Loop beenden Deck ${id}`}>
            EXIT
          </Pad>
        </div>
      </div>
    </section>
  );
}
