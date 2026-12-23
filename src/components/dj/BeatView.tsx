import { useRef } from "react";
import { decks } from "@/audio/decks";
import { beatOffset } from "@/audio/math";
import { otherDeck, type DeckId } from "@/controls/defs";
import { setText, useFrame } from "./useFrame";

const COL = {
  bg: "#08090c",
  A: "#00d0ff",
  B: "#ff3d7f",
  beat: "rgba(255,255,255,.18)",
  bar: "rgba(255,255,255,.55)",
  loop: "rgba(255,208,0,.22)",
  hot: "#ffd000",
  cue: "#ff8800",
  pos: "#ffffff",
};
/** Seconds shown left and right of the playhead. */
const SPAN = 3;

/** Zoomed, scrolling waveform with beat lines (bars brighter) and a "beats in time?" readout. */
export function BeatView({ id }: { id: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sync = useRef<HTMLSpanElement>(null);
  const dk = decks[id];

  useFrame(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const W = cv.width;
    const H = cv.height;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, W, H);
    if (!dk.duration) {
      setText(sync.current, "");
      return;
    }
    const pos = dk.pos();
    const t0 = pos - SPAN;
    const pxPerSec = W / (2 * SPAN);
    const x = (t: number) => (t - t0) * pxPerSec;

    if (dk.loop) {
      g.fillStyle = COL.loop;
      g.fillRect(x(dk.loop.s), 0, x(dk.loop.e) - x(dk.loop.s), H);
    }
    // waveform: detail peaks (100/s) or, for old tracks, the overview peaks
    const p = dk.detail ?? dk.peaks;
    if (p) {
      const rate = p.length / dk.duration;
      g.fillStyle = COL[id];
      for (let px = 0; px < W; px += 2) {
        const v = p[Math.floor((t0 + px / pxPerSec) * rate)] ?? 0;
        const h = v * H * 0.9;
        g.fillRect(px, (H - h) / 2, 2, h);
      }
    }
    // beat grid
    if (dk.bpm) {
      const b = dk.beatLen();
      for (let n = Math.ceil((t0 - dk.grid) / b); ; n++) {
        const t = dk.grid + n * b;
        if (t > pos + SPAN) break;
        if (t < 0) continue;
        g.fillStyle = n % 4 === 0 ? COL.bar : COL.beat;
        g.fillRect(Math.round(x(t)), 0, n % 4 === 0 ? 2 : 1, H);
      }
    }
    g.fillStyle = COL.hot;
    for (const h of dk.hot)
      if (h != null && Math.abs(h - pos) < SPAN) g.fillRect(x(h) - 1, 0, 3, H);
    if (Math.abs(dk.cuePt - pos) < SPAN) {
      g.fillStyle = COL.cue;
      g.fillRect(x(dk.cuePt) - 1, 0, 3, H);
    }
    g.fillStyle = COL.pos;
    g.fillRect(W / 2 - 1, 0, 2, H);

    // are the beats in time with the other deck?
    const o = decks[otherDeck(id)];
    if (dk.playing && o.playing && dk.bpm && o.bpm) {
      const ms = Math.round(
        (beatOffset(pos, dk.beatLen(), dk.grid, o.pos(), o.beatLen(), o.grid) / dk.rate) * 1000,
      );
      setText(sync.current, Math.abs(ms) <= 15 ? "im Takt" : `${ms > 0 ? "+" : ""}${ms} ms`);
      sync.current?.setAttribute("data-ok", String(Math.abs(ms) <= 15));
    } else setText(sync.current, "");
  });

  return (
    <div className="relative min-h-0 flex-1">
      <canvas
        ref={ref}
        width={1200}
        height={160}
        aria-label={`Zoom-Wellenform mit Beats Deck ${id}`}
        className="block h-full w-full rounded-md bg-well shadow-[inset_0_0_0_1px_oklch(1_0_0/6%)]"
      />
      <span
        ref={sync}
        title="Abstand der Schläge zum anderen Deck"
        className="absolute right-1.5 top-1 rounded bg-black/60 px-1.5 font-mono text-[10px] text-orange-300 data-[ok=true]:text-emerald-400"
      />
    </div>
  );
}
