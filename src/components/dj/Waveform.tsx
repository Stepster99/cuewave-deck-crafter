import { useRef } from "react";
import { decks } from "@/audio/decks";
import type { DeckId } from "@/controls/defs";
import { useFrame } from "./useFrame";

// Canvas colours (canvas cannot read Tailwind classes) — same values as the design tokens.
const COL = {
  bg: "#08090c",
  played: "#555c6e",
  A: "#00d0ff",
  B: "#ff3d7f",
  loop: "rgba(255,208,0,.25)",
  hot: "#ffd000",
  cue: "#ff8800",
  pos: "#ffffff",
};

/** Whole-track waveform with position, cue (orange), hot cues (yellow) and loop. Click = jump. */
export function Waveform({ id }: { id: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dk = decks[id];

  useFrame(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const W = cv.width;
    const H = cv.height;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, W, H);
    const p = dk.peaks;
    if (!p || !dk.duration) return;
    const pos = dk.pos() / dk.duration;
    const bw = Math.ceil(W / p.length);
    for (let i = 0; i < p.length; i++) {
      g.fillStyle = i / p.length < pos ? COL.played : COL[id];
      const h = (p[i] ?? 0) * H * 0.95;
      g.fillRect((i * W) / p.length, (H - h) / 2, bw, h);
    }
    const x = (t: number) => (t / dk.duration) * W;
    if (dk.loop) {
      g.fillStyle = COL.loop;
      g.fillRect(x(dk.loop.s), 0, x(dk.loop.e) - x(dk.loop.s), H);
    }
    g.fillStyle = COL.hot;
    for (const h of dk.hot) if (h != null) g.fillRect(x(h), 0, 3, H);
    g.fillStyle = COL.cue;
    g.fillRect(x(dk.cuePt), 0, 3, H);
    g.fillStyle = COL.pos;
    g.fillRect(pos * W - 1, 0, 3, H);
  });

  return (
    <canvas
      ref={ref}
      width={1200}
      height={200}
      aria-label={`Wellenform Deck ${id}`}
      className="block min-h-0 w-full flex-1 basis-[104px] cursor-pointer rounded-md bg-well shadow-[inset_0_0_0_1px_oklch(1_0_0/6%)]"
      onClick={(e) => {
        if (!dk.duration) return;
        const r = e.currentTarget.getBoundingClientRect();
        dk.seek(((e.clientX - r.left) / r.width) * dk.duration);
      }}
    />
  );
}
