/** Pure DJ math shared by the audio engine, MIDI and tests. No browser APIs here. */
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const fmtTime = (s: number) => {
  const t = Math.max(0, s || 0);
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
};

export type XfadeCurve = "soft" | "normal" | "cut";

/**
 * Crossfader: v = 0 → only A, v = 1 → only B.
 * soft   = constant power with eased ends: long, smooth blend (default)
 * normal = plain constant power
 * cut    = scratch curve: both full until close to the edge
 */
export const xfadeGains = (v: number, curve: XfadeCurve = "normal") => {
  const x = clamp(v, 0, 1);
  if (curve === "cut") {
    const e = 0.06;
    return { a: clamp((1 - x) / e, 0, 1), b: clamp(x / e, 0, 1) };
  }
  const t = curve === "soft" ? x * x * (3 - 2 * x) : x;
  return { a: Math.cos((t * Math.PI) / 2), b: Math.sin((t * Math.PI) / 2) };
};

/** Constant-power headphone mix: v = 0 → only cue, v = 1 → only master. */
export const cueMixGains = (v: number) => ({
  cue: Math.cos((v * Math.PI) / 2),
  master: Math.sin((v * Math.PI) / 2),
});

/** Channel fader curve (quadratic). */
export const faderGain = (v: number) => v * v;

export type FilterSetting =
  { type: "allpass" } | { type: "lowpass" | "highpass"; frequency: number; q: number };

/** One-knob filter: left = low-pass, right = high-pass, centre = off. */
export function filterSetting(v: number): FilterSetting {
  if (Math.abs(v) < 0.03) return { type: "allpass" };
  if (v < 0) return { type: "lowpass", frequency: 20000 * Math.pow(200 / 20000, -v), q: 1 };
  return { type: "highpass", frequency: 20 * Math.pow(8000 / 20, v), q: 1 };
}

/** Echo delay time = 3/4 beat at the current playback rate. */
export const echoDelay = (beatLen: number, rate: number) => clamp((beatLen * 0.75) / rate, 0.01, 2);

/** Pitch (in %) a deck needs to match another deck's effective BPM, limited to the fader's range. */
export const syncPitch = (ownBpm: number, targetEffectiveBpm: number, range = 8) =>
  clamp((targetEffectiveBpm / ownBpm - 1) * 100, -range, range);

/** Seconds to shift a deck so its beat phase matches the other deck's. */
export function phaseShift(
  ownPos: number,
  ownBeat: number,
  otherPos: number,
  otherBeat: number,
  ownGrid = 0,
  otherGrid = 0,
) {
  const ph = (p: number, b: number) => (((p % b) + b) % b) / b;
  const phO = ph(otherPos - otherGrid, otherBeat);
  const phD = ph(ownPos - ownGrid, ownBeat);
  let df = phO - phD;
  if (df > 0.5) df -= 1;
  if (df < -0.5) df += 1;
  return df * ownBeat;
}

/** Which deck is going out: the playing one, or the one the crossfader favours if both play. */
export function echoOutDeck(playing: { A: boolean; B: boolean }, xf: number): "A" | "B" | null {
  if (playing.A && playing.B) return xf <= 0.5 ? "A" : "B";
  if (playing.A) return "A";
  if (playing.B) return "B";
  return null;
}

/** Nearest beat to t (seconds) on a grid that starts at `grid`. */
export const snapToBeat = (t: number, beat: number, grid = 0) =>
  beat > 0 ? Math.max(0, grid + Math.round((t - grid) / beat) * beat) : t;

/** How far deck 1's beat is ahead (+) or behind (−) deck 2's, in seconds of deck 1. */
export const beatOffset = (
  pos1: number,
  beat1: number,
  grid1: number,
  pos2: number,
  beat2: number,
  grid2: number,
) => -phaseShift(pos1, beat1, pos2, beat2, grid1, grid2);
