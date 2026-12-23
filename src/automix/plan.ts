/** Decisions of the auto mix: order of the songs, which part is played, how to get to the next one. */
import { keysMatch } from "@/audio/key";
import type { BeatMap } from "@/beats/beatmap";
import type { Layer } from "@/beats/styles";
import type { Track } from "@/library/db";

export type Energy = "off" | "soft" | "party" | "full";
export type Length = "short" | "medium" | "full";
/** Bars played per song. */
const BARS: Record<Exclude<Length, "full">, number> = { short: 32, medium: 64 };
/** More tempo change than this sounds wrong. */
export const MAX_STRETCH = 6;

/** How much faster (%) a song must run to match `target` BPM; half and double time count as equal. */
export function stretch(bpm: number, target: number) {
  if (!bpm || !target) return Infinity;
  return [1, 2, 0.5]
    .map((m) => (target / (bpm * m) - 1) * 100)
    .reduce((a, b) => (Math.abs(b) < Math.abs(a) - 0.01 ? b : a));
}

type Song = Pick<Track, "id" | "bpm" | "key">;
/** Effort of a transition: tempo change in %, plus a penalty for clashing keys. */
const cost = (a: Song, b: Song) => {
  const s = Math.min(12, Math.abs(stretch(b.bpm, a.bpm)));
  return s + (s > MAX_STRETCH ? 6 : 0) + (keysMatch(a.key, b.key) ? 0 : 2.5);
};

/** Chain of songs with the smoothest transitions, starting with the first one. */
export function orderSongs<T extends Song>(songs: T[]): T[] {
  const rest = [...songs];
  const out = rest.splice(0, 1);
  while (rest.length) {
    const last = out[out.length - 1]!;
    let best = 0;
    rest.forEach((s, i) => {
      if (cost(last, s) < cost(last, rest[best]!)) best = i;
    });
    out.push(...rest.splice(best, 1));
  }
  return out;
}

/** Picks `n` songs that go well together, starting from a random one. */
export function suggestSongs(all: Track[], n: number, random = Math.random): Track[] {
  const pool = all.filter((t) => t.bpm && t.key && !t.bad && t.duration > 90 && t.duration < 720);
  if (!pool.length) return [];
  const out = [pool.splice(Math.floor(random() * pool.length), 1)[0]!];
  while (out.length < n && pool.length) {
    const last = out[out.length - 1]!;
    // one of the twelve best, so that every suggestion is different
    const good = pool
      .map((t, i) => ({ i, c: cost(last, t) + random() * 0.5 }))
      .sort((a, b) => a.c - b.c)
      .slice(0, 12)
      .filter((x, _, l) => x.c <= l[0]!.c + 3);
    out.push(pool.splice(good[Math.floor(random() * good.length)]!.i, 1)[0]!);
  }
  return out;
}

export interface Cut {
  /** Beats of the track where it enters and where the transition out of it has finished. */
  in: number;
  out: number;
}
/** Which part of a song to play: whole 8-bar phrases with the most energy. */
export function planCut(m: BeatMap, length: Length): Cut {
  const n = m.bars.length;
  const end = Math.max(1, n);
  const loudBar = (b: number) => (m.bars[b] ?? 0) > 0.45 * m.loud;
  let first = 0;
  while (first < end - 1 && !loudBar(first)) first++;
  let last = end;
  while (last > first + 1 && !loudBar(last - 1)) last--;
  const phrase = (b: number) => Math.floor((b - m.phrase) / 8) * 8 + m.phrase;
  if (length === "full" || last - first <= BARS[length] + 8) {
    const from = Math.max(0, phrase(first));
    let to = phrase(last);
    if (to < from + 16) to = last;
    return { in: from * 4, out: Math.max(from + 4, to) * 4 };
  }
  const want = BARS[length];
  const sum = [0];
  for (const b of m.bars) sum.push(sum[sum.length - 1]! + b);
  let best = Math.max(0, phrase(first));
  let top = -1;
  for (let s = phrase(first); s + want <= last; s += 8) {
    if (s < 0) continue;
    // Loud on average; a calmer start that builds up is better than one that falls off.
    const mean = (a: number, b: number) => (sum[b]! - sum[a]!) / (b - a);
    const v = mean(s, s + want) + 0.25 * (mean(s + 8, s + 16) - mean(s, s + 8));
    if (v > top * 1.01) [best, top] = [s, v];
  }
  return { in: best * 4, out: (best + want) * 4 };
}

export type Kind = "blend" | "drop" | "echo";
export interface Transition {
  kind: Kind;
  /** Length of the overlap in beats. */
  beats: number;
  /** Pitch (%) the next song starts with. */
  pitch: number;
}
export function planTransition(
  from: { bpm: number; key: string; clear: boolean },
  to: { bpm: number; key: string; clear: boolean },
  count: number,
): Transition {
  const pitch = stretch(to.bpm, from.bpm);
  // Tempos too far apart or no clear beat: let the old song ring out instead of forcing it.
  if (Math.abs(pitch) > MAX_STRETCH || !from.clear || !to.clear)
    return { kind: "echo", beats: 4, pitch: 0 };
  // Clashing keys must not sound together for long: hard change on the "1".
  if (!keysMatch(from.key, to.key) || count % 3 === 2) return { kind: "drop", beats: 4, pitch };
  return { kind: "blend", beats: 32, pitch };
}

/** Which beats play along in a bar (`since` = bars since the song came in). */
export function layersFor(
  energy: Energy,
  s: { bar: number; since: number; mixing: boolean; quiet: boolean; clear: boolean },
): Layer[] {
  if (energy === "off" || !s.clear) return [];
  // Leave every new song alone for four bars, so that it can be recognised.
  if (!s.mixing && s.since < 4) return [];
  if (energy === "soft") return s.bar % 16 < 8 ? ["hats"] : ["hats", "perc"];
  const phrase = Math.floor(s.bar / 8) % 2;
  if (s.mixing) return ["kick", "clap", "hats", "perc"];
  if (energy === "full")
    return phrase ? ["kick", "clap", "hats", "perc"] : ["kick", "clap", "hats"];
  // Song pauses for breath: the beat keeps the floor moving.
  if (s.quiet) return ["kick", "hats"];
  return phrase ? ["clap", "hats", "perc"] : ["hats", "perc"];
}
