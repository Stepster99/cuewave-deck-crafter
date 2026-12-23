/** All drums and effects are computed here: no sample files, no third-party rights. */
export type Drum =
  | "kick"
  | "kickHard"
  | "kick808"
  | "kickSoft"
  | "clap"
  | "snare"
  | "rim"
  | "hat"
  | "openHat"
  | "ride"
  | "shaker"
  | "tamb"
  | "bongoHi"
  | "bongoLo"
  | "cowbell"
  | "bass"
  | "crash"
  | "impact"
  | "airhorn"
  | "siren"
  | "crowd";

const TAU = Math.PI * 2;
const rng = (seed: number) => {
  let r = seed;
  return () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
};
const make = (sr: number, len: number, f: (t: number, i: number) => number, peak: number) => {
  const d = new Float32Array(Math.round(sr * len));
  let m = 0;
  for (let i = 0; i < d.length; i++) {
    d[i] = f(i / sr, i);
    m = Math.max(m, Math.abs(d[i]!));
  }
  const fade = Math.min(d.length, Math.round(sr * 0.01));
  for (let i = 0; i < d.length; i++)
    d[i] = (d[i]! * peak * Math.min(1, (d.length - i) / fade)) / (m || 1);
  return d;
};
/** Kick: sine whose pitch falls from `from` to `to` Hz, plus a click. */
const kick = (sr: number, from: number, to: number, fall: number, decay: number, drive: number) => {
  let ph = 0;
  return make(
    sr,
    Math.min(0.9, 5 / decay),
    (t) => {
      ph += (TAU * (to + (from - to) * Math.exp(-t * fall))) / sr;
      return Math.tanh(drive * Math.sin(ph) * Math.exp(-t * decay)) + 0.25 * Math.exp(-t * 900);
    },
    0.95,
  );
};
/** Noise through a simple band: high-pass at `hp`, low-pass at `lp` Hz. */
const noiseBand = (sr: number, seed: number, hp: number, lp: number) => {
  const r = rng(seed);
  const a = 1 - Math.exp((-TAU * hp) / sr);
  const b = 1 - Math.exp((-TAU * lp) / sr);
  let l1 = 0;
  let l2 = 0;
  let o = 0;
  return () => {
    const x = r();
    l1 += a * (x - l1);
    l2 += a * (x - l1 - l2);
    o += b * (x - l1 - l2 - o);
    return o;
  };
};
/** Metallic partials for hats, ride and crash. */
const metal = (t: number, base: number) => {
  let s = 0;
  for (const m of [2, 3.01, 4.16, 5.43, 6.79, 8.21]) s += Math.sign(Math.sin(TAU * base * m * t));
  return s / 6;
};
const saw = (p: number) => 2 * (p - Math.floor(p + 0.5));

export function renderDrum(name: Drum, sr: number): Float32Array {
  switch (name) {
    case "kick":
      return kick(sr, 220, 49, 38, 9, 1.6);
    case "kickHard":
      return kick(sr, 330, 54, 45, 10, 3);
    case "kickSoft":
      return kick(sr, 150, 52, 30, 13, 1.1);
    case "kick808":
      return kick(sr, 140, 43, 26, 5.5, 1.5);
    case "clap": {
      const n = noiseBand(sr, 11, 900, 6500);
      return make(
        sr,
        0.35,
        (t) => {
          let e = Math.exp(-Math.max(0, t - 0.028) * 20) * (t > 0.028 ? 1 : 0);
          for (const s of [0, 0.009, 0.019]) if (t >= s) e += 0.7 * Math.exp(-(t - s) * 260);
          return n() * e;
        },
        0.75,
      );
    }
    case "snare": {
      const n = noiseBand(sr, 12, 1200, 9000);
      return make(
        sr,
        0.3,
        (t) =>
          0.9 * n() * Math.exp(-t * 19) +
          0.5 * Math.sin(TAU * (185 * t + 2 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 26),
        0.75,
      );
    }
    case "rim":
      return make(
        sr,
        0.08,
        (t) =>
          Math.sin(TAU * 1750 * t) * Math.exp(-t * 110) +
          0.5 * Math.sin(TAU * 480 * t) * Math.exp(-t * 80),
        0.6,
      );
    case "hat": {
      const n = noiseBand(sr, 13, 7500, 16000);
      return make(sr, 0.07, (t) => (n() + 0.25 * metal(t, 540)) * Math.exp(-t * 75), 0.42);
    }
    case "openHat": {
      const n = noiseBand(sr, 14, 7000, 16000);
      return make(sr, 0.32, (t) => (n() + 0.3 * metal(t, 540)) * Math.exp(-t * 13), 0.42);
    }
    case "ride": {
      const n = noiseBand(sr, 15, 6000, 15000);
      return make(sr, 0.5, (t) => (0.5 * n() + 0.5 * metal(t, 610)) * Math.exp(-t * 9), 0.3);
    }
    case "shaker": {
      const n = noiseBand(sr, 16, 5000, 12000);
      return make(
        sr,
        0.1,
        (t) => n() * Math.min(1, t * 60) * Math.exp(-Math.max(0, t - 0.02) * 50),
        0.3,
      );
    }
    case "tamb": {
      const n = noiseBand(sr, 17, 8000, 17000);
      return make(sr, 0.18, (t) => n() * (Math.exp(-t * 60) + 0.5 * Math.exp(-t * 18)), 0.35);
    }
    case "bongoHi":
      return make(
        sr,
        0.2,
        (t) => Math.sin(TAU * (390 * t + 0.6 * (1 - Math.exp(-t * 90)))) * Math.exp(-t * 26),
        0.5,
      );
    case "bongoLo":
      return make(
        sr,
        0.28,
        (t) => Math.sin(TAU * (255 * t + 0.6 * (1 - Math.exp(-t * 90)))) * Math.exp(-t * 19),
        0.55,
      );
    case "cowbell":
      return make(
        sr,
        0.25,
        (t) =>
          (Math.sign(Math.sin(TAU * 562 * t)) + Math.sign(Math.sin(TAU * 845 * t))) *
          Math.exp(-t * 18),
        0.3,
      );
    case "bass": {
      // 55 Hz (A); other notes by playback speed
      let lp = 0;
      const k = 1 - Math.exp((-TAU * 420) / sr);
      return make(
        sr,
        0.5,
        (t) => {
          lp += k * (0.6 * saw(55 * t) + 0.8 * Math.sin(TAU * 55 * t) - lp);
          return lp * Math.min(1, t * 300) * Math.exp(-t * 5);
        },
        0.7,
      );
    }
    case "crash": {
      const n = noiseBand(sr, 18, 3500, 15000);
      return make(sr, 2.2, (t) => (n() + 0.25 * metal(t, 470)) * Math.exp(-t * 2.2), 0.5);
    }
    case "impact": {
      const n = noiseBand(sr, 19, 200, 5000);
      let ph = 0;
      return make(
        sr,
        2.5,
        (t) => {
          ph += (TAU * (32 + 90 * Math.exp(-t * 9))) / sr;
          return Math.tanh(2 * Math.sin(ph)) * Math.exp(-t * 2.4) + 0.5 * n() * Math.exp(-t * 4);
        },
        0.85,
      );
    }
    case "airhorn": {
      // three short blasts and a long one
      const on = (t: number) =>
        [
          [0, 0.11],
          [0.15, 0.26],
          [0.3, 0.41],
          [0.45, 1.25],
        ].reduce(
          (e, [a = 0, b = 0]) =>
            Math.max(e, t >= a && t < b ? Math.min(1, (t - a) * 120, (b - t) * 60) : 0),
          0,
        );
      return make(
        sr,
        1.3,
        (t) => {
          const f = 466 * (1 - 0.03 * Math.exp(-(t % 0.15) * 60));
          return (
            Math.tanh(1.6 * (saw(f * t) + saw(f * 1.006 * t) + 0.8 * saw(f * 1.26 * t))) * on(t)
          );
        },
        0.5,
      );
    }
    case "siren": {
      let ph = 0;
      return make(
        sr,
        2,
        (t) => {
          ph += (700 + 420 * Math.sin(TAU * 1 * t - Math.PI / 2)) / sr;
          return Math.tanh(1.5 * Math.sin(TAU * ph)) * Math.min(1, t * 20, (2 - t) * 6);
        },
        0.38,
      );
    }
    case "crowd": {
      const a = noiseBand(sr, 20, 500, 2600);
      const r = rng(21);
      let w = 0;
      return make(
        sr,
        3.2,
        (t, i) => {
          if (i % 64 === 0) w += 0.02 * (r() - w); // uneven, like many people
          return a() * (1 + 6 * w) * Math.min(1, t * 4) * Math.min(1, (3.2 - t) / 1.6);
        },
        0.4,
      );
    }
  }
}

/** Rising noise that ends exactly after `len` seconds. */
export function renderRiser(sr: number, len: number): Float32Array {
  const r = rng(31);
  let l = 0;
  let h = 0;
  let ph = 0;
  return make(
    sr,
    len,
    (t) => {
      const x = t / len;
      const f = 300 * 30 ** x;
      const k = 1 - Math.exp((-TAU * f) / sr);
      l += k * (r() - l);
      h += k * 0.5 * (l - h);
      ph += (220 * 4 ** x) / sr;
      return ((l - h) * 1.5 + 0.12 * saw(ph)) * x * x;
    },
    0.5,
  );
}
