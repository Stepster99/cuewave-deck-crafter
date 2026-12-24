/** Picks songs from the library that suit an exercise. Pure. */
import type { Track } from "@/library/db";
import { fits } from "@/library/match";

/** Beats that belong together in nearly all dance music: a new part starts every 32. */
export const BLOCK = 32;

const beats = (t: Track) => ((t.duration - (t.grid ?? 0)) * t.bpm) / 60;
const usable = (t: Track) => !!t.bpm && !t.bad && beats(t) >= BLOCK * 4;

/** Partner for a tempo and key: matching key first, then the closest tempo within `range` %. */
export function partner(tracks: readonly Track[], a: Track, range: number): Track | null {
  let best: Track | null = null;
  let score = Infinity;
  for (const t of tracks) {
    if (t.id === a.id || !usable(t)) continue;
    const off = Math.abs(a.bpm / t.bpm - 1) * 100;
    if (off > range) continue;
    const s = off + (fits(t, { key: a.key ?? "", bpm: a.bpm }) ? 0 : 100);
    if (s < score) {
      score = s;
      best = t;
    }
  }
  return best;
}

/** Two songs that go together, a different pair each time. */
export function pickPair(
  tracks: readonly Track[],
  range: number,
  rnd: () => number = Math.random,
): [Track, Track] | null {
  const pool = tracks.filter(usable);
  const from = Math.floor(rnd() * pool.length);
  let second: [Track, Track] | null = null; // same tempo, but the keys do not match
  for (let i = 0; i < Math.min(pool.length, 50); i++) {
    const a = pool[(from + i) % pool.length]!;
    const b = partner(pool, a, range);
    if (b && fits(b, { key: a.key ?? "", bpm: a.bpm })) return [a, b];
    if (b) second ??= [a, b];
  }
  return second;
}
