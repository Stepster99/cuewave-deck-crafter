import { useRef, type PointerEvent } from "react";
import { decks } from "@/audio/decks";
import type { DeckId } from "@/controls/defs";
import { selectLearn } from "@/midi/midi";
import { useStore } from "@/store";
import { useFrame } from "./useFrame";

const angleAt = (e: PointerEvent<HTMLDivElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  return (
    (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) /
    Math.PI
  );
};

/** Jog wheel: turn to scrub while paused, to bend the tempo while playing. */
export function Jog({ id }: { id: DeckId }) {
  const ctl = `${id}.jog`;
  const dk = decks[id];
  const learn = useStore((s) => s.learn);
  const selected = useStore((s) => s.learnTarget === ctl);
  const platter = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);

  useFrame(() => {
    // 33⅓ rpm = 200° per second
    if (platter.current) platter.current.style.transform = `rotate(${(dk.pos() * 200) % 360}deg)`;
  });

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (learn) {
      e.preventDefault();
      selectLearn(ctl);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = angleAt(e);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (last.current == null) return;
    const a = angleAt(e);
    let d = a - last.current;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    last.current = a;
    dk.jogDelta += d * 0.6; // same unit as relative encoder ticks
  };
  const up = () => {
    last.current = null;
  };

  return (
    <div
      data-ctl={ctl}
      data-sel={selected}
      aria-label={`Jog Deck ${id}`}
      title="Drehen: Scrub (pausiert) / Tempo-Bend (spielend)"
      className="relative size-[128px] shrink-0 cursor-grab touch-none rounded-full border border-border bg-chassis p-2 shadow-key active:cursor-grabbing"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div
        ref={platter}
        className="relative size-full rounded-full border border-border bg-[repeating-radial-gradient(circle,var(--secondary)_0_2px,var(--well)_2px_5px)]"
      >
        <div className="absolute left-1/2 top-1 h-5 w-1 -translate-x-1/2 rounded-full bg-deck shadow-[0_0_8px_var(--deck)]" />
      </div>
      <div className="pointer-events-none absolute inset-[36%] flex items-center justify-center rounded-full border border-border bg-card text-lg font-bold text-deck">
        {id}
      </div>
    </div>
  );
}
