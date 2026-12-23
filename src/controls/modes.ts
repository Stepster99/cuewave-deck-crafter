/** Controller modes that are not audio state: pad mode, vinyl/scratch, EQ kills, filter → low. */
import type { DeckId } from "./defs";

export type PadMode = "hotcue" | "loops" | "sampler";
export type KillMode = "acapella" | "instru";
export interface Kill {
  mode: KillMode;
  /** EQ values before the kill, restored when it is switched off. */
  lo: number;
  mid: number;
}
export interface DeckModes {
  padMode: PadMode;
  /** Vinyl on: touching the platter scrubs instead of bending the tempo. */
  vinyl: boolean;
  touch: boolean;
  kill: Kill | null;
}

const fresh = (): DeckModes => ({ padMode: "hotcue", vinyl: true, touch: false, kill: null });

export const modes: Record<DeckId, DeckModes> & { filterLow: boolean } = {
  A: fresh(),
  B: fresh(),
  /** The controller's filter knob drives EQ low instead of the filter. */
  filterLow: false,
};

export const KILL_DB = -24;
export const nextPadMode = (m: PadMode): PadMode =>
  m === "hotcue" ? "loops" : m === "loops" ? "sampler" : "hotcue";
/** What a controller pad (1–4) does in the current pad mode. */
export function padTarget(dk: DeckId, n: number): string {
  const m = modes[dk].padMode;
  if (m === "hotcue") return `${dk}.hc${n}`;
  if (m === "sampler") return `smp${n + (dk === "B" ? 4 : 0)}`;
  return `${dk}.${PAD_LOOPS[n - 1] ?? "loopoff"}`;
}
/** Loop targets of pads 1–4 in LOOPS mode. */
export const PAD_LOOPS = ["loop1", "loop4", "loop8", "loopoff"] as const;

/**
 * ACAPEL = low + mid kill, INSTRU = mid kill. Pressing the active one again restores the
 * EQ values from before; pressing the other one switches over.
 */
export function toggleKill(cur: Kill | null, want: KillMode, eq: { lo: number; mid: number }) {
  const base = cur ? { lo: cur.lo, mid: cur.mid } : eq;
  if (cur?.mode === want) return { kill: null, ...base };
  const kill: Kill = { mode: want, ...base };
  return { kill, lo: want === "acapella" ? KILL_DB : base.lo, mid: KILL_DB };
}
