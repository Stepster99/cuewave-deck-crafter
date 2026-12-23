import { useRef, type PointerEvent, type ReactNode } from "react";
import { clamp } from "@/audio/math";
import { press, setCtl } from "@/controls/actions";
import { isBipolar, posToValue, RANGES, valueToPos } from "@/controls/defs";
import { cn } from "@/lib/utils";
import { selectLearn } from "@/midi/midi";
import { useStore } from "@/store";

function useControl(id: string) {
  const value = useStore((s) => s.ctl[id] ?? RANGES[id]?.def ?? 0);
  const learn = useStore((s) => s.learn);
  const selected = useStore((s) => s.learnTarget === id);
  return { value, learn, selected, pos: valueToPos(id, value) };
}

const snap = (id: string, pos: number, width: number) =>
  isBipolar(id) && Math.abs(pos - 0.5) < width ? 0.5 : pos;

const reset = (id: string) => setCtl(id, RANGES[id]?.def ?? 0);

/** Rotary knob: drag up/down, Shift = fine, double-click = reset. */
export function Knob({ id, label, size = 40 }: { id: string; label: string; size?: number }) {
  const { value, learn, selected, pos } = useControl(id);
  const drag = useRef<{ y: number; pos: number } | null>(null);
  const C = 2 * Math.PI * 19;
  const arc = C * 0.75;
  const from = isBipolar(id) ? Math.min(0.5, pos) : 0;
  const len = isBipolar(id) ? Math.abs(pos - 0.5) : pos;

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (learn) {
      e.preventDefault();
      selectLearn(id);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, pos };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = clamp(d.pos + (d.y - e.clientY) / (e.shiftKey ? 600 : 140), 0, 1);
    setCtl(id, posToValue(id, snap(id, p, 0.025)));
  };
  const up = () => {
    drag.current = null;
  };

  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        data-ctl={id}
        data-sel={selected}
        role="slider"
        aria-label={label}
        aria-valuemin={RANGES[id]?.min}
        aria-valuemax={RANGES[id]?.max}
        aria-valuenow={Number(value.toFixed(2))}
        title={`${label}: ${value.toFixed(2)}`}
        className="cursor-ns-resize touch-none rounded-full"
        style={{ width: size, height: size }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={() => !learn && reset(id)}
      >
        <svg viewBox="0 0 48 48" className="size-full">
          <g transform="rotate(135 24 24)" fill="none" strokeWidth="3" strokeLinecap="round">
            <circle
              cx="24"
              cy="24"
              r="19"
              className="stroke-well"
              strokeDasharray={`${arc} ${C}`}
            />
            <circle
              cx="24"
              cy="24"
              r="19"
              className="stroke-deck"
              strokeDasharray={`${len * arc} ${C}`}
              strokeDashoffset={-from * arc}
            />
          </g>
          <circle cx="24" cy="24" r="14" className="fill-secondary stroke-border" strokeWidth="1" />
          <line
            x1="24"
            y1="12"
            x2="24"
            y2="19"
            className="stroke-foreground"
            strokeWidth="2.5"
            strokeLinecap="round"
            transform={`rotate(${-135 + pos * 270} 24 24)`}
          />
        </svg>
      </div>
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
    </div>
  );
}

/** Linear fader, vertical or horizontal. Double-click = reset. */
export function Fader({
  id,
  label,
  vertical = false,
  length = 140,
  className,
}: {
  id: string;
  label: string;
  vertical?: boolean;
  length?: number;
  className?: string;
}) {
  const { value, learn, selected, pos } = useControl(id);
  const active = useRef(false);

  const apply = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const pad = 10; // half the cap
    const p = vertical
      ? 1 - (e.clientY - r.top - pad) / (r.height - pad * 2)
      : (e.clientX - r.left - pad) / (r.width - pad * 2);
    setCtl(id, posToValue(id, snap(id, clamp(p, 0, 1), 0.012)));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (learn) {
      e.preventDefault();
      selectLearn(id);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current = true;
    apply(e);
  };
  const up = () => {
    active.current = false;
  };

  return (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <div
        data-ctl={id}
        data-sel={selected}
        role="slider"
        aria-label={label}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-valuemin={RANGES[id]?.min}
        aria-valuemax={RANGES[id]?.max}
        aria-valuenow={Number(value.toFixed(2))}
        className={cn(
          "relative touch-none rounded-sm",
          vertical ? "w-9 cursor-ns-resize" : "h-9 cursor-ew-resize",
        )}
        style={vertical ? { height: length } : { width: length }}
        onPointerDown={down}
        onPointerMove={(e) => active.current && apply(e)}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={() => !learn && reset(id)}
      >
        <div
          className={cn(
            "absolute rounded-full bg-well shadow-[inset_0_1px_2px_oklch(0_0_0/60%)]",
            vertical
              ? "inset-y-1 left-1/2 w-1.5 -translate-x-1/2"
              : "inset-x-1 top-1/2 h-1.5 -translate-y-1/2",
          )}
        />
        {isBipolar(id) && (
          <div
            className={cn(
              "absolute bg-muted-foreground/60",
              vertical ? "left-0 right-0 top-1/2 h-px" : "bottom-0 top-0 left-1/2 w-px",
            )}
          />
        )}
        <div
          className={cn(
            "absolute rounded-[3px] border border-border bg-secondary shadow-key",
            "after:absolute after:bg-deck after:content-['']",
            vertical
              ? "left-0 h-5 w-9 after:inset-x-1 after:top-1/2 after:h-0.5 after:-translate-y-1/2"
              : "top-0 h-9 w-5 after:inset-y-1 after:left-1/2 after:w-0.5 after:-translate-x-1/2",
          )}
          style={
            vertical
              ? { bottom: `calc(${pos} * (100% - 20px))` }
              : { left: `calc(${pos} * (100% - 20px))` }
          }
        />
      </div>
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
    </div>
  );
}

const TONES = {
  deck: "border-deck bg-deck text-primary-foreground shadow-[0_0_14px_var(--deck)]",
  hot: "border-hot bg-hot text-primary-foreground shadow-[0_0_12px_var(--hot)]",
  cue: "border-cue bg-cue text-primary-foreground shadow-[0_0_12px_var(--cue)]",
} as const;

/** Hardware-style button. Lights up with the same state the controller LED gets. */
export function Pad({
  id,
  label,
  children,
  tone = "deck",
  className,
}: {
  id: string;
  label: string;
  children: ReactNode;
  tone?: keyof typeof TONES;
  className?: string;
}) {
  const on = useStore((s) => !!s.leds[id]);
  const learn = useStore((s) => s.learn);
  const selected = useStore((s) => s.learnTarget === id);
  const release = () => {
    if (!learn && id.endsWith(".cue")) press(id, false);
  };
  return (
    <button
      type="button"
      data-ctl={id}
      data-sel={selected}
      aria-label={label}
      aria-pressed={on}
      className={cn(
        "flex h-9 min-w-9 items-center justify-center rounded-md border px-2 text-xs font-semibold tracking-wide transition-colors active:translate-y-px",
        on
          ? TONES[tone]
          : "border-border bg-secondary text-foreground shadow-key hover:border-deck",
        className,
      )}
      onPointerDown={() => (learn ? selectLearn(id) : press(id, true))}
      onPointerUp={release}
      onPointerLeave={release}
    >
      {children}
    </button>
  );
}
