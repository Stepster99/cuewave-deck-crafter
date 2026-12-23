import { useRef, useState, type ReactNode } from "react";
import { decks } from "@/audio/decks";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { setPitchRange } from "@/controls/actions";
import { PITCH_RANGES, type DeckId } from "@/controls/defs";
import { setTempo } from "@/library/library";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";

const btn =
  "flex h-8 items-center justify-center rounded-md border border-border bg-secondary px-2 text-xs font-semibold shadow-key hover:border-primary disabled:opacity-40";

/** Click on the BPM display: correct tempo and beat grid, choose the pitch range. */
export function TempoMenu({ id, children }: { id: DeckId; children: ReactNode }) {
  const bpm = useStore((s) => s.deckMeta[id].bpm);
  const range = useStore((s) => s.pitchRange);
  const [text, setText] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const dk = decks[id];
  const set = (v: number) => void setTempo(id, { bpm: v });
  const commit = () => {
    const v = Number(text?.replace(",", "."));
    if (text !== null && v >= 40 && v <= 250) set(v);
    setText(null);
  };
  const tap = () => {
    const now = performance.now();
    const last = taps.current.at(-1);
    if (last && now - last > 2000) taps.current = [];
    taps.current = [...taps.current, now].slice(-16);
    const n = taps.current.length - 1;
    // You tap along with what you hear, so the pitch fader has to be taken out again.
    if (n >= 3) set(60000 / ((now - (taps.current[0] ?? now)) / n) / dk.rate);
  };
  const none = !bpm;

  return (
    <Popover onOpenChange={() => (taps.current = [])}>
      <PopoverTrigger
        aria-label={`Tempo Deck ${id} anpassen`}
        title="BPM – klicken zum Korrigieren"
        className="shrink-0 rounded px-1 hover:bg-secondary"
      >
        {children}
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2 p-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            className={cn(btn, "flex-1")}
            disabled={none}
            onClick={() => set(bpm / 2)}
          >
            ÷ 2
          </button>
          <input
            aria-label={`BPM Deck ${id}`}
            inputMode="decimal"
            value={text ?? (bpm ? bpm.toLocaleString("de-DE") : "")}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation(); // the letters are deck shortcuts elsewhere
              if (e.key === "Enter") commit();
            }}
            className="h-8 w-20 select-text rounded-md border border-border bg-well text-center font-mono text-sm outline-hidden focus:border-primary"
          />
          <button
            type="button"
            className={cn(btn, "flex-1")}
            disabled={none}
            onClick={() => set(bpm * 2)}
          >
            × 2
          </button>
        </div>
        <button type="button" className={cn(btn, "h-10")} onClick={tap}>
          TAP – im Takt klicken
        </button>
        <button
          type="button"
          className={btn}
          disabled={none}
          onClick={() => void setTempo(id, { grid: dk.pos() })}
        >
          Hier ist die „1“ (Beatgrid setzen)
        </button>
        <div className="flex gap-1.5">
          <button
            type="button"
            className={cn(btn, "flex-1")}
            disabled={none}
            onClick={() => void setTempo(id, { grid: dk.grid - 0.01 })}
          >
            ◂ Linien 10 ms
          </button>
          <button
            type="button"
            className={cn(btn, "flex-1")}
            disabled={none}
            onClick={() => void setTempo(id, { grid: dk.grid + 0.01 })}
          >
            Linien 10 ms ▸
          </button>
        </div>
        <span className="mt-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
          Pitch-Bereich (beide Decks)
        </span>
        <div className="flex gap-1.5" role="radiogroup" aria-label="Pitch-Bereich">
          {PITCH_RANGES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={r === range}
              onClick={() => setPitchRange(r)}
              className={cn(
                btn,
                "flex-1",
                r === range && "border-primary bg-primary/20 text-primary",
              )}
            >
              ±{r} %
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
