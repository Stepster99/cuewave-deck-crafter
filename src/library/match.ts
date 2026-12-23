import { keysMatch } from "@/audio/key";
import type { Track } from "./db";

/** What fitting tracks are compared with: the deck that is playing (or simply loaded). */
export interface MatchRef {
  key: string;
  bpm: number;
}
/** Fits for mixing: harmonic key and a tempo within ±8 %. */
export const fits = (t: Track, r: MatchRef) =>
  keysMatch(t.key, r.key) && !!t.bpm && !!r.bpm && Math.abs(t.bpm / r.bpm - 1) <= 0.08;
