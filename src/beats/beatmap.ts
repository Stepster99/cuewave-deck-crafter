/**
 * Beat map of a whole track: exact tempo, the "1" of the bars, 8-bar phrases, loudness per bar and
 * slow tempo drift. The quick library scan gives the tempo to about half a BPM; over a whole song
 * that would be off by several beats, so everything that has to lock onto a track uses this map.
 * Pure functions (run in beatmap.worker.ts).
 */
export interface BeatMap {
  bpm: number;
  /** Time of beat 0, the first "1" in the track (seconds). */
  grid: number;
  /** Deviation from the even grid in seconds, one value every DRIFT_STEP beats; empty = steady. */
  drift: number[];
  /** 0 = no clear beat, 1 = very clear. */
  confidence: number;
  /** Loudness (RMS) of each bar, bar 0 starts at beat 0. */
  bars: number[];
  /** 8-bar phrases start at bars n·8 + phrase. */
  phrase: number;
  /** Loudness of the loud parts (RMS). */
  loud: number;
  duration: number;
}
export const DRIFT_STEP = 8;

const driftAt = (m: BeatMap, beat: number) => {
  const d = m.drift;
  if (!d.length) return 0;
  const x = Math.max(0, Math.min(d.length - 1, beat / DRIFT_STEP));
  const i = Math.floor(x);
  const a = d[i] ?? 0;
  return a + ((d[i + 1] ?? a) - a) * (x - i);
};
/** Time of a beat (may be fractional) in the track. */
export const beatTime = (m: BeatMap, beat: number) =>
  m.grid + (beat * 60) / m.bpm + driftAt(m, beat);
/** Beat position at a time in the track. */
export function beatIndex(m: BeatMap, t: number) {
  let b = ((t - m.grid) * m.bpm) / 60;
  for (let i = 0; i < 2; i++) b = ((t - m.grid - driftAt(m, b)) * m.bpm) / 60;
  return b;
}

const HOP_S = 0.0029;
/** An attack is noticed this much after it starts (measured with synthetic drums). */
const LATE_S = 0.0015;

interface Envelopes {
  fps: number;
  onset: Float32Array;
  /** Energy per hop: bass, low mids, mids, highs. */
  bands: Float32Array[];
}

function envelopes(d: Float32Array, sr: number): Envelopes {
  const hop = Math.max(1, Math.round(sr * HOP_S));
  const n = Math.floor(d.length / hop);
  const bands = [0, 1, 2, 3].map(() => new Float32Array(n));
  const k = [150, 800, 4000].map((f) => 1 - Math.exp((-2 * Math.PI * f) / sr));
  const [k1 = 0, k2 = 0, k3 = 0] = k;
  let a1 = 0;
  let b1 = 0;
  let l2 = 0;
  let l3 = 0;
  for (let i = 0; i < n; i++) {
    let e0 = 0;
    let e1 = 0;
    let e2 = 0;
    let e3 = 0;
    for (let j = i * hop, z = j + hop; j < z; j++) {
      const x = d[j]!;
      a1 += k1 * (x - a1);
      b1 += k1 * (a1 - b1);
      l2 += k2 * (x - l2);
      l3 += k3 * (x - l3);
      e0 += b1 * b1;
      e1 += (l2 - a1) * (l2 - a1);
      e2 += (l3 - l2) * (l3 - l2);
      e3 += (x - l3) * (x - l3);
    }
    bands[0]![i] = e0 / hop;
    bands[1]![i] = e1 / hop;
    bands[2]![i] = e2 / hop;
    bands[3]![i] = e3 / hop;
  }
  const fps = sr / hop;
  const onset = new Float32Array(n);
  // Follower with instant attack and slow release: the waves of a bass note are not onsets.
  const rel = Math.exp(-1 / (0.05 * fps));
  bands.forEach((e, b) => {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += e[i]!;
    mean /= n || 1;
    if (mean < 1e-12) return;
    const flux = new Float32Array(n);
    let env = 0;
    let prev = 0;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      env = Math.max(e[i]!, env * rel);
      const v = Math.log(1 + (4 * env) / mean);
      flux[i] = Math.max(0, v - prev);
      sum += flux[i]!;
      prev = v;
    }
    const w = [1, 0.25, 0.3, 0.2][b]! / (sum / n || 1);
    for (let i = 0; i < n; i++) onset[i]! += flux[i]! * w;
  });
  return { fps, onset, bands };
}

/** Folds the onsets onto one beat; returns the strongest phase (0…1) and how clear it is. */
function fold(idx: Int32Array, val: Float32Array, period: number, bins: number) {
  const h = new Float32Array(bins);
  let sum = 0;
  for (let i = 0; i < idx.length; i++) {
    const p = idx[i]! / period;
    const b = Math.floor((p - Math.floor(p)) * bins) % bins;
    h[b]! += val[i]!;
    sum += val[i]!;
  }
  let best = 0;
  let at = 0;
  for (let b = 0; b < bins; b++) {
    const s = h[b]! + 0.6 * (h[(b + 1) % bins]! + h[(b + bins - 1) % bins]!);
    if (s > best) {
      best = s;
      at = b;
    }
  }
  return { phase: (at + 0.5) / bins, clear: sum ? (best * bins) / (2.2 * sum) : 0 };
}

/** Pitch-class content of every beat (130–1000 Hz), for spotting chord changes. */
function beatChroma(d: Float32Array, sr: number, time: (beat: number) => number, beats: number) {
  const dec = Math.max(1, Math.round(sr / 5512));
  const r = sr / dec;
  const lp = new Float32Array(Math.floor(d.length / dec));
  for (let i = 0; i < lp.length; i++) {
    let s = 0;
    for (let j = 0; j < dec; j++) s += d[i * dec + j]!;
    lp[i] = s / dec;
  }
  const coef = Array.from(
    { length: 36 },
    (_, n) => 2 * Math.cos((2 * Math.PI * 130.81 * 2 ** (n / 12)) / r),
  );
  return Array.from({ length: beats }, (_, b) => {
    const from = Math.max(0, Math.round(time(b) * r));
    const to = Math.min(lp.length, Math.round(time(b + 1) * r));
    const c = new Array<number>(12).fill(0);
    coef.forEach((k, n) => {
      let s1 = 0;
      let s2 = 0;
      for (let i = from; i < to; i++) {
        const s0 = lp[i]! + k * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      c[n % 12]! += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2));
    });
    const len = Math.hypot(...c) || 1;
    return c.map((x) => x / len);
  });
}

const normalise = (v: number[]) => {
  const m = v.reduce((a, b) => a + Math.abs(b), 0) / (v.length || 1) || 1;
  return v.map((x) => x / m);
};
const best = (scores: number[]) => scores.indexOf(Math.max(...scores));

/**
 * @param coarse tempo from the library (or typed in by hand); searched ±1.5 % around it
 * @param one time of a "1" set by hand, if there is one
 */
export function buildBeatMap(d: Float32Array, sr: number, coarse: number, one?: number): BeatMap {
  const duration = d.length / sr;
  const { fps, onset, bands } = envelopes(d, sr);
  const n = onset.length;
  // Only real onsets count: keeps the search fast.
  const strong: number[] = [];
  for (let i = 0; i < n; i++) if (onset[i]! > 0.5) strong.push(i);
  const idx = Int32Array.from(strong);
  const val = Float32Array.from(strong, (i) => Math.min(onset[i]!, 60));

  // 1. Exact tempo: over the whole song even a tiny error smears the folded beats.
  const beats0 = (duration * coarse) / 60;
  const step = coarse / Math.max(800, beats0 * 24);
  let bpm = coarse;
  let top = 0;
  for (let b = coarse * 0.985; b <= coarse * 1.015; b += step) {
    const c = fold(idx, val, (fps * 60) / b, 64).clear;
    if (c > top) {
      top = c;
      bpm = b;
    }
  }
  // Studio tempos are nearly always whole numbers: take it when it fits practically as well.
  const whole = Math.round(bpm);
  if (Math.abs(whole - bpm) < 4 * step) {
    const c = fold(idx, val, (fps * 60) / whole, 64).clear;
    if (c >= top * 0.97) bpm = whole;
  }
  const f = fold(idx, val, (fps * 60) / bpm, 160);
  const beatLen = 60 / bpm;
  let grid = f.phase * beatLen;
  const at = (t: number) => {
    const i = Math.round(t * fps - 0.5);
    return i > 0 && i < n - 1 ? onset[i]! + 0.5 * (onset[i - 1]! + onset[i + 1]!) : 0;
  };

  // 2. Follow slow drift: offset of the real beats from the even grid in windows of 16 beats.
  const total = Math.max(1, Math.floor((duration - grid) / beatLen));
  const windows = Math.floor(total / DRIFT_STEP) + 1;
  const local = (w: number, centre: number, range: number, tilt = 0) => {
    let o = centre;
    let s = -1;
    let sum = 0;
    let cnt = 0;
    for (let x = centre - range; x <= centre + range; x += 1 / fps / 2) {
      let v = 0;
      for (let k = -8; k < 8; k++)
        v += at(grid + (w * DRIFT_STEP + k) * beatLen + x + (tilt * k) / DRIFT_STEP);
      sum += v;
      cnt++;
      if (v > s * 1.0001) {
        s = v;
        o = x;
      }
    }
    return { o, s, clear: sum ? (s * cnt) / sum : 0 };
  };
  /** Same, but the tempo may also change by a little within the window. */
  const tilted = (w: number, centre: number, range: number, slope: number, steps = 2) => {
    let win = { ...local(w, centre, range, slope), tilt: slope };
    for (let q = -steps; q <= steps; q++) {
      const t = slope + q * 0.008;
      const l = local(w, centre, range, t);
      if (l.s > win.s * 1.05) win = { ...l, tilt: t };
    }
    return win;
  };
  let drift: number[] = [];
  let anchorTilt = 0;
  let anchorW = 0;
  let anchorS = 0;
  let anchorO = 0;
  for (let w = 0; w < windows; w++) {
    const l = tilted(w, 0, beatLen / 2, 0, 5);
    if (l.s > anchorS * 1.02) [anchorW, anchorS, anchorO, anchorTilt] = [w, l.s, l.o, l.tilt];
  }
  const raw = new Array<number>(windows).fill(0);
  raw[anchorW] = anchorO;
  const solid = new Set([anchorW]); // windows with real drums
  for (const dir of [1, -1]) {
    let from = anchorW; // last window with a solid beat
    let slope = anchorTilt * dir;
    for (let w = anchorW + dir; w >= 0 && w < windows; w += dir) {
      const gap = Math.abs(w - from);
      const l = tilted(
        w,
        raw[from]! + slope * gap,
        Math.min(0.06, 0.02 + 0.006 * gap),
        slope * dir,
      );
      if (l.s < 0.12 * anchorS || l.clear < 2.5) {
        raw[w] = raw[from]! + slope * gap; // break without drums: carry on as before
        continue;
      }
      if (l.s > 0.5 * anchorS) solid.add(w);
      const old = raw[from]!;
      const now = (l.o - old) / gap;
      for (let k = 1; k <= gap; k++) raw[from + k * dir] = old + now * k; // bridge the break
      slope = gap > 1 ? l.tilt * dir : 0.5 * slope + 0.5 * now;
      from = w;
    }
    // Nothing solid follows any more: do not run off with the last trend.
    for (let w = from + dir; w >= 0 && w < windows; w += dir) raw[w] = raw[from]!;
  }
  const smooth = raw.map((_, i) => {
    const s = raw.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? 0;
  });
  // Soft chords seem to start a little late: whether the tempo is steady is decided by the drums.
  const drums = smooth.filter((_, w) => solid.has(w)).sort((a, b) => a - b);
  const mid = drums[Math.floor(drums.length / 2)] ?? 0;
  if (drums.every((x) => Math.abs(x - mid) < 0.009)) grid += mid;
  else drift = smooth;
  grid -= LATE_S;

  // 3. The "1": chords, sounds and sections change there, the snare sits on 2 and 4.
  let map: BeatMap = { bpm, grid, drift, confidence: 0, bars: [], phrase: 0, loud: 0, duration };
  const time = (b: number) => beatTime(map, b);
  const levels = Array.from({ length: total }, (_, b) => {
    const from = Math.max(0, Math.round(time(b) * fps));
    const to = Math.min(n, Math.round(time(b + 1) * fps));
    return bands.map((e) => {
      let s = 0;
      for (let i = from; i < to; i++) s += e[i]!;
      return s / Math.max(1, to - from);
    });
  });
  const logs = levels.map((v) => v.map((x) => Math.log(1e-6 + x)));
  const avg = (from: number, len: number) =>
    [0, 1, 2, 3].map((q) => {
      let s = 0;
      for (let k = from; k < from + len; k++) s += logs[k]?.[q] ?? -13.8;
      return s / len;
    });
  const dist = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]!), 0);
  let shift = 0;
  if (one !== undefined) shift = ((Math.round((one - grid) / beatLen) % 4) + 4) % 4;
  else if (total > 16) {
    const chroma = beatChroma(d, sr, time, total);
    const chord = normalise(
      chroma.map((c, b) => {
        const p = chroma[b - 1];
        return p ? 1 - c.reduce((s, x, i) => s + x * p[i]!, 0) : 0;
      }),
    );
    const section = normalise(
      logs.map((_, b) => (b >= 4 && b < total - 4 ? dist(avg(b, 4), avg(b - 4, 4)) ** 2 : 0)),
    );
    const snare = levels.map((v) => Math.log(1e-6 + v[2]! + v[3]!));
    const score = [0, 0, 0, 0];
    for (let b = 1; b < total - 1; b++) {
      score[b % 4]! += chord[b]! + 0.5 * section[b]!;
      // louder highs than its neighbours: probably a 2 or a 4
      const s = Math.max(-1, Math.min(1, snare[b]! - (snare[b - 1]! + snare[b + 1]!) / 2));
      score[(b + 1) % 4]! += 0.4 * s;
      score[(b + 3) % 4]! += 0.4 * s;
    }
    shift = best(score);
  }
  const first = time(shift);
  // Beat 0 = the first "1" that lies inside the track.
  const back = Math.floor(first / (4 * beatLen));
  const zero = shift - 4 * back;
  const g0 = grid + zero * beatLen;
  if (drift.length) {
    const old = map;
    drift = Array.from({ length: windows + 1 }, (_, i) => driftAt(old, i * DRIFT_STEP + zero));
  }
  map = { ...map, grid: g0, drift };

  // 4. Loudness per bar and the 8-bar phrases.
  const bars: number[] = [];
  const barLogs: number[][] = [];
  for (let b = 0; beatTime(map, b * 4 + 4) <= duration; b++) {
    const from = Math.max(0, Math.round(beatTime(map, b * 4) * fps));
    const to = Math.min(n, Math.round(beatTime(map, b * 4 + 4) * fps));
    const e = bands.map((x) => {
      let s = 0;
      for (let i = from; i < to; i++) s += x[i]!;
      return s / Math.max(1, to - from);
    });
    bars.push(Math.sqrt(e.reduce((a, x) => a + x, 0)));
    barLogs.push(e.map((x) => Math.log(1e-6 + x)));
  }
  const mean4 = (from: number) =>
    [0, 1, 2, 3].map(
      (q) => [0, 1, 2, 3].reduce((s, k) => s + (barLogs[from + k]?.[q] ?? -13.8), 0) / 4,
    );
  const ph = new Array<number>(8).fill(0);
  for (let b = 4; b + 4 <= bars.length; b++) ph[b % 8]! += dist(mean4(b), mean4(b - 4)) ** 2;
  const sorted = [...bars].sort((a, b) => a - b);
  return {
    ...map,
    confidence: Math.max(0, Math.min(1, (f.clear - 2) / 6)),
    bars,
    phrase: best(ph),
    loud: sorted[Math.floor(sorted.length * 0.75)] ?? 0,
  };
}
