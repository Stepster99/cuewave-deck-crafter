/** How loud a track sounds, and the gain that makes all tracks equally loud. No browser APIs. */
import { clamp } from "./math";

type Coef = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** The two filters of ITU-R BS.1770 ("K-weighting"), worked out for any sample rate. */
function kWeight(sr: number): [Coef, Coef] {
  const shelf = (): Coef => {
    const K = Math.tan((Math.PI * 1681.974450955533) / sr);
    const Q = 0.7071752369554196;
    const Vh = 10 ** (3.999843853973347 / 20);
    const Vb = Vh ** 0.4996667741545416;
    const a0 = 1 + K / Q + K * K;
    return [
      (Vh + (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - Vh)) / a0,
      (Vh - (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - 1)) / a0,
      (1 - K / Q + K * K) / a0,
    ];
  };
  const highpass = (): Coef => {
    const K = Math.tan((Math.PI * 38.13547087602444) / sr);
    const Q = 0.5003270373238773;
    const a0 = 1 + K / Q + K * K;
    return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  };
  return [shelf(), highpass()];
}

/** Quietest value given back (silence). */
export const SILENT = -70;

/**
 * Loudness in LUFS from one channel (both channels of a song are nearly equally loud). Quiet
 * parts such as intros and breaks are left out, as the standard asks for.
 */
export function measureLoudness(d: Float32Array, sr: number): number {
  const [p, q] = kWeight(sr);
  const hop = Math.round(sr * 0.1);
  const parts: number[] = [];
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i + hop <= d.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + hop; j++) {
      const x = d[j] ?? 0;
      const y = p[0] * x + p[1] * x1 + p[2] * x2 - p[3] * y1 - p[4] * y2;
      const z = y - 2 * y1 + y2 - q[3] * z1 - q[4] * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      e += z * z;
    }
    parts.push(e / hop);
  }
  const blocks: number[] = []; // 400 ms each, a new one every 100 ms
  for (let i = 3; i < parts.length; i++)
    blocks.push((parts[i]! + parts[i - 1]! + parts[i - 2]! + parts[i - 3]!) / 4);
  const lufs = (e: number) => (e > 0 ? -0.691 + 10 * Math.log10(2 * e) : -Infinity);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const heard = blocks.filter((e) => lufs(e) > SILENT);
  const gate = lufs(mean(heard)) - 10;
  const l = lufs(mean(heard.filter((e) => lufs(e) > gate)));
  return Number.isFinite(l) ? Math.round(l * 10) / 10 : SILENT;
}

/** Every track is brought to this loudness. */
export const TARGET_LUFS = -11;
/** Gain factor for a measured track; 1 while nothing is known. Very quiet files are raised by 9 dB at most. */
export const levelGain = (lufs: number | undefined) =>
  lufs === undefined || lufs <= -50 ? 1 : 10 ** (clamp(TARGET_LUFS - lufs, -12, 9) / 20);
