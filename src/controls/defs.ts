/** Control IDs, ranges and value curves shared by screen controls, MIDI and keyboard. */
import { clamp } from "@/audio/math";

export type DeckId = "A" | "B";
export const DECK_IDS: readonly DeckId[] = ["A", "B"];
export const otherDeck = (d: DeckId): DeckId => (d === "A" ? "B" : "A");

export interface Range {
  min: number;
  max: number;
  def: number;
}

const DECK_AXES: Record<string, Range> = {
  vol: { min: 0, max: 1, def: 0.9 },
  gain: { min: 0, max: 2, def: 1 },
  hi: { min: -24, max: 6, def: 0 },
  mid: { min: -24, max: 6, def: 0 },
  lo: { min: -24, max: 6, def: 0 },
  filter: { min: -1, max: 1, def: 0 },
  echo: { min: 0, max: 1, def: 0 },
  pitch: { min: -8, max: 8, def: 0 },
  jog: { min: -1, max: 1, def: 0 },
};

export const RANGES: Record<string, Range> = {
  xfader: { min: 0, max: 1, def: 0.5 },
  master: { min: 0, max: 1, def: 0.8 },
  cuemix: { min: 0, max: 1, def: 0 },
  hpvol: { min: 0, max: 1, def: 0.8 },
};
for (const dk of DECK_IDS)
  for (const [k, r] of Object.entries(DECK_AXES)) RANGES[`${dk}.${k}`] = r;

export const BTN_KEYS = [
  "cue", "play", "sync", "keylock", "pfl", "nudgeP", "nudgeM", "hcdel",
  "loop1", "loop4", "loop8", "loopoff", "hc1", "hc2", "hc3", "hc4", "load",
] as const;

/** Targets without an on-screen element (MIDI only) — selectable in learn mode. */
export const HIDDEN_CTLS = ["A.load", "B.load", "lib.up", "lib.down", "lib.scroll"] as const;
export const HIDDEN_LABELS: Record<string, string> = {
  "A.load": "Auf Deck A laden",
  "B.load": "Auf Deck B laden",
  "lib.up": "Bibliothek: nach oben",
  "lib.down": "Bibliothek: nach unten",
  "lib.scroll": "Bibliothek: Browse-Encoder",
};

export const isBtnCtl = (id: string) =>
  /\.(cue|play|sync|keylock|pfl|nudgeP|nudgeM|hcdel|loop\d|loopoff|hc\d|load)$|^lib\.(up|down)$/.test(id);

const isEq = (id: string) => /\.(hi|mid|lo)$/.test(id);
/** Controls whose resting point sits in the middle of their travel. */
export const isBipolar = (id: string) => /\.(hi|mid|lo|filter|pitch|jog)$/.test(id);

/** Travel 0…1 → value. EQ is split so the centre is exactly 0 dB (−24 dB … 0 … +6 dB). */
export function posToValue(id: string, pos: number): number {
  const r = RANGES[id];
  if (!r) return 0;
  const p = clamp(pos, 0, 1);
  if (isEq(id)) return p < 0.5 ? r.min * (1 - p * 2) : r.max * (p - 0.5) * 2;
  return r.min + p * (r.max - r.min);
}

export function valueToPos(id: string, v: number): number {
  const r = RANGES[id];
  if (!r) return 0;
  if (isEq(id)) return clamp(v < 0 ? 0.5 * (1 - v / r.min) : 0.5 + (v / r.max) * 0.5, 0, 1);
  return clamp((v - r.min) / (r.max - r.min), 0, 1);
}
