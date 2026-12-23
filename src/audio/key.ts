/** Musical key: detection from the audio and the Camelot notation DJs use ("8A" = A minor). */
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NOTES = ["C", "Des", "D", "Es", "E", "F", "Fis", "G", "As", "A", "B", "H"];

/** Pitch class (0 = C) and mode → Camelot. Neighbours on the wheel are a fifth apart. */
export function camelot(pc: number, minor: boolean) {
  const major = minor ? (pc + 3) % 12 : pc;
  return `${((((major * 7) % 12) + 7) % 12) + 1}${minor ? "A" : "B"}`;
}

const NAMES = new Map<string, string>();
NOTES.forEach((n, pc) => {
  NAMES.set(camelot(pc, false), `${n}-Dur`);
  NAMES.set(camelot(pc, true), `${n.toLowerCase()}-Moll`);
});
export const keyName = (k: string) => NAMES.get(k) ?? "";

/** Sorts 1A, 1B, 2A … 12B; unknown keys last. */
export const keyOrder = (k: string | undefined) =>
  k ? parseInt(k, 10) * 2 + (k.endsWith("B") ? 1 : 0) : 99;

/** Harmonic mixing: same key, relative major/minor, or one step around the wheel. */
export function keysMatch(a: string | undefined, b: string | undefined) {
  if (!a || !b) return false;
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  if (na === nb) return true;
  const step = Math.abs(na - nb);
  return a.slice(-1) === b.slice(-1) && (step === 1 || step === 11);
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i]!;
      re[i] = re[j]!;
      re[j] = r;
      const m = im[i]!;
      im[i] = im[j]!;
      im[j] = m;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const cs = Math.cos((-2 * Math.PI) / len);
    const sn = Math.sin((-2 * Math.PI) / len);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = i; k < i + half; k++) {
        const l = k + half;
        const xr = re[l]! * wr - im[l]! * wi;
        const xi = re[l]! * wi + im[l]! * wr;
        re[l] = re[k]! - xr;
        im[l] = im[k]! - xi;
        re[k] = re[k]! + xr;
        im[k] = im[k]! + xi;
        const t = wr * cs - wi * sn;
        wi = wr * sn + wi * cs;
        wr = t;
      }
    }
  }
}

function correlate(chroma: number[], profile: number[], root: number) {
  const mc = chroma.reduce((a, b) => a + b, 0) / 12;
  const mp = profile.reduce((a, b) => a + b, 0) / 12;
  let num = 0;
  let dc = 0;
  let dp = 0;
  for (let i = 0; i < 12; i++) {
    const c = chroma[(i + root) % 12]! - mc;
    const p = profile[i]! - mp;
    num += c * p;
    dc += c * c;
    dp += p * p;
  }
  return num / Math.sqrt(dc * dp || 1);
}

/** Key from up to 100 s of audio: tone peaks between 65 and 1050 Hz, compared with key profiles. "" = no tones. */
export function detectKey(d: Float32Array, sampleRate: number): string {
  const dec = Math.max(1, Math.round(sampleRate / 11025));
  const sr = sampleRate / dec;
  const N = 8192;
  const start = Math.floor(Math.min(15 * sampleRate, d.length / 8));
  const end = Math.min(d.length, start + 100 * sampleRate);
  const lo = Math.ceil((65 * N) / sr);
  const hi = Math.floor((1050 * N) / sr);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const mag = new Float64Array(hi + 2);
  const chroma = new Array<number>(12).fill(0);
  for (let at = start; at + N * dec <= end; at += N * dec) {
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let j = 0; j < dec; j++) s += d[at + i * dec + j]!;
      re[i] = (s / dec) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
    }
    fft(re, im);
    let max = 0;
    for (let b = lo - 1; b <= hi + 1; b++) {
      mag[b] = Math.hypot(re[b]!, im[b]!);
      if (mag[b]! > max) max = mag[b]!;
    }
    if (max < 0.5) continue; // silence
    const frame = new Array<number>(12).fill(0);
    let sum = 0;
    for (let b = lo; b <= hi; b++) {
      const m = mag[b]!;
      if (m < max * 0.03 || m <= mag[b - 1]! || m < mag[b + 1]!) continue; // drums and noise have no clear peaks
      const pc = ((Math.round(12 * Math.log2((b * sr) / N / 440)) % 12) + 21) % 12;
      const w = Math.sqrt(m);
      frame[pc]! += w;
      sum += w;
    }
    if (sum) for (let i = 0; i < 12; i++) chroma[i]! += frame[i]! / sum;
  }
  if (!chroma.some((c) => c > 0)) return "";
  let best = "";
  let score = -Infinity;
  for (let root = 0; root < 12; root++)
    for (const minor of [false, true]) {
      const c = correlate(chroma, minor ? MINOR : MAJOR, root);
      if (c > score) {
        score = c;
        best = camelot(root, minor);
      }
    }
  return best;
}

/** Root note of a Camelot key as pitch class (0 = C), null when unknown. */
export function keyRoot(k: string): number | null {
  for (let pc = 0; pc < 12; pc++)
    if (camelot(pc, false) === k || camelot(pc, true) === k) return pc;
  return null;
}
