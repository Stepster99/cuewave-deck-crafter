/**
 * Track analysis: waveform peaks and BPM detection.
 * The pure functions run inside a Web Worker (analysis.worker.ts); decoding happens on the
 * main thread because decodeAudioData is not available in workers.
 */
import { detectKey } from "./key";
import { measureLoudness } from "./loudness";

export const PEAK_COUNT = 1200;
/** Peaks per second for the zoomed, scrolling waveform. */
export const DETAIL_RATE = 100;
export const detailCount = (duration: number) => Math.max(1, Math.round(duration * DETAIL_RATE));

export function computePeaks(d: Float32Array, n = PEAK_COUNT): Float32Array {
  const step = Math.floor(d.length / n);
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * step, e = j + step; j < e; j += 8) {
      const v = Math.abs(d[j] ?? 0);
      if (v > m) m = v;
    }
    p[i] = m;
  }
  return p;
}

/** Energy onsets + autocorrelation (70–180 BPM) on a 60 s excerpt, folded into 85–175 BPM. */
export function detectBPM(d: Float32Array, sampleRate: number, duration: number): number {
  const hop = 512;
  const start = Math.floor(Math.min(30, duration / 4) * sampleRate);
  const end = Math.min(d.length, start + 60 * sampleRate);
  const env: number[] = [];
  let prev = 0;
  for (let i = start; i + hop < end; i += hop) {
    let e = 0;
    for (let j = 0; j < hop; j++) {
      const s = d[i + j] ?? 0;
      e += s * s;
    }
    env.push(Math.max(0, e - prev));
    prev = e;
  }
  const at = (i: number) => env[Math.round(i)] ?? 0;
  const fps = sampleRate / hop;
  let best = 0;
  let bestBpm = 120;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (fps * 60) / bpm;
    let s = 0;
    for (let i = 0; i + lag * 4 < env.length; i++)
      s += at(i) * (at(i + lag) + 0.5 * at(i + lag * 2) + 0.25 * at(i + lag * 4));
    if (s > best) {
      best = s;
      bestBpm = bpm;
    }
  }
  while (bestBpm < 85) bestBpm *= 2;
  while (bestBpm > 175) bestBpm /= 2;
  return Math.round(bestBpm * 10) / 10;
}

/**
 * Where the first beat sits (seconds, 0 … one beat): folds the onset envelope onto the beat
 * period and takes the strongest phase. Lets SYNC line up the beats, not just the tempo.
 */
export function detectBeatOffset(
  d: Float32Array,
  sampleRate: number,
  duration: number,
  bpm: number,
): number {
  if (!bpm) return 0;
  const hop = 128;
  const start = Math.floor(Math.min(30, duration / 4) * sampleRate);
  const end = Math.min(d.length, start + 30 * sampleRate);
  const period = (60 / bpm) * sampleRate; // in samples
  const bins = Math.max(1, Math.round(period / hop));
  const fold: number[] = new Array<number>(bins).fill(0);
  let prev = 0;
  for (let i = start; i + hop < end; i += hop) {
    let e = 0;
    for (let j = 0; j < hop; j++) {
      const s = d[i + j] ?? 0;
      e += s * s;
    }
    const on = Math.max(0, e - prev);
    prev = e;
    const b = Math.floor(((i % period) / period) * bins) % bins;
    fold[b] = (fold[b] ?? 0) + on;
  }
  let best = 0;
  for (let b = 1; b < bins; b++) if ((fold[b] ?? 0) > (fold[best] ?? 0)) best = b;
  return ((best + 0.5) * hop) / sampleRate;
}

export interface AnalysisRequest {
  id: number;
  data: Float32Array;
  sampleRate: number;
  duration: number;
}
export interface AnalysisResult {
  id: number;
  bpm: number;
  key: string;
  grid: number;
  /** Loudness in LUFS. */
  loud: number;
  peaks: Float32Array;
  detail: Float32Array;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (r: AnalysisResult) => void>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<AnalysisResult>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  }
  return worker;
}

/** Analyse a decoded track off the main thread. `duration`: full length when only the start was decoded. */
export async function analyzeBuffer(buf: AudioBuffer, duration = buf.duration) {
  const data = buf.getChannelData(0).slice();
  const { sampleRate } = buf;
  try {
    const w = getWorker();
    const id = ++seq;
    const res = await new Promise<AnalysisResult>((ok, err) => {
      pending.set(id, ok);
      w.onerror = (e) => err(new Error(e.message));
      const req: AnalysisRequest = { id, data, sampleRate, duration };
      w.postMessage(req, [data.buffer]);
    });
    return {
      bpm: res.bpm,
      key: res.key,
      grid: res.grid,
      loud: res.loud,
      peaks: res.peaks,
      detail: res.detail,
      duration,
    };
  } catch {
    // Worker unavailable: analyse on the main thread instead.
    worker = null;
    const copy = buf.getChannelData(0);
    const bpm = detectBPM(copy, sampleRate, duration);
    const grid = detectBeatOffset(copy, sampleRate, duration, bpm);
    return {
      bpm,
      key: detectKey(copy, sampleRate),
      grid,
      loud: measureLoudness(copy, sampleRate),
      peaks: computePeaks(copy),
      detail: computePeaks(copy, detailCount(duration)),
      duration,
    };
  }
}
