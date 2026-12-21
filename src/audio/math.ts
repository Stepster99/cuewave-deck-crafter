/** Pure DJ math shared by the audio engine, MIDI and tests. No browser APIs here. */
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const fmtTime = (s: number) => {
  const t = Math.max(0, s || 0);
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
};

/** Constant-power crossfader: v = 0 → only A, v = 1 → only B. */
export const xfadeGains = (v: number) => ({
  a: Math.cos((v * Math.PI) / 2),
  b: Math.cos(((1 - v) * Math.PI) / 2),
});

/** Constant-power headphone mix: v = 0 → only cue, v = 1 → only master. */
export const cueMixGains = (v: number) => ({
  cue: Math.cos((v * Math.PI) / 2),
  master: Math.sin((v * Math.PI) / 2),
});

/** Channel fader curve (quadratic). */
export const faderGain = (v: number) => v * v;

export type FilterSetting =
  | { type: "allpass" }
  | { type: "lowpass" | "highpass"; frequency: number; q: number };

/** One-knob filter: left = low-pass, right = high-pass, centre = off. */
export function filterSetting(v: number): FilterSetting {
  if (Math.abs(v) < 0.03) return { type: "allpass" };
  if (v < 0) return { type: "lowpass", frequency: 20000 * Math.pow(200 / 20000, -v), q: 1 };
  return { type: "highpass", frequency: 20 * Math.pow(8000 / 20, v), q: 1 };
}

/** Echo delay time = 3/4 beat at the current playback rate. */
export const echoDelay = (beatLen: number, rate: number) => clamp((beatLen * 0.75) / rate, 0.01, 2);

/** Pitch (in %) a deck needs to match another deck's effective BPM, limited to ±8 %. */
export const syncPitch = (ownBpm: number, targetEffectiveBpm: number) =>
  clamp((targetEffectiveBpm / ownBpm - 1) * 100, -8, 8);

/** Seconds to shift a deck so its beat phase matches the other deck's. */
export function phaseShift(ownPos: number, ownBeat: number, otherPos: number, otherBeat: number) {
  const phO = (otherPos % otherBeat) / otherBeat;
  const phD = (ownPos % ownBeat) / ownBeat;
  let df = phO - phD;
  if (df > 0.5) df -= 1;
  if (df < -0.5) df += 1;
  return df * ownBeat;
}
