import { describe, expect, it } from "vitest";
import { beatIndex, beatTime, buildBeatMap } from "@/beats/beatmap";

const sr = 22050;
/** A little song: kick, clap on 2 and 4, off-beat hats, chords changing every bar, sections. */
function song(o: {
  bpm: number;
  first: number;
  bars: number;
  pickup?: number;
  drift?: (beat: number) => number;
  hats?: number;
}) {
  const beat = 60 / o.bpm;
  const t = (b: number) => o.first + b * beat + (o.drift?.(b) ?? 0);
  const d = new Float32Array(Math.ceil((t(o.bars * 4) + 1) * sr));
  const add = (at: number, len: number, f: (x: number) => number) => {
    const s = Math.round(at * sr);
    for (let i = 0; i < len * sr; i++) if (s + i >= 0 && s + i < d.length) d[s + i]! += f(i / sr);
  };
  let r = 1;
  const noise = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const chords = [
    [220, 262, 330],
    [175, 220, 262],
    [262, 330, 392],
    [196, 247, 294],
  ];
  for (let b = -(o.pickup ?? 0); b < o.bars * 4; b++) {
    const bar = Math.floor(b / 4);
    const part = Math.floor(bar / 8); // intro, main, break, main …
    const drums = b >= 0 && part % 3 !== 2;
    if (drums)
      add(
        t(b),
        0.25,
        (x) =>
          0.7 * Math.sin(2 * Math.PI * (50 * x + 4 * (1 - Math.exp(-x * 40)))) * Math.exp(-x * 14),
      );
    if (drums && part > 0 && b % 2 !== 0) add(t(b), 0.15, (x) => 0.3 * noise() * Math.exp(-x * 25));
    if (b >= 0) add(t(b) + beat / 2, 0.05, (x) => (o.hats ?? 0.15) * noise() * Math.exp(-x * 80));
    const c = chords[((bar % 4) + 4) % 4]!;
    add(
      t(b),
      beat,
      (x) => c.reduce((s, f) => s + 0.05 * Math.sin(2 * Math.PI * f * x), 0) * Math.min(1, x * 100),
    );
  }
  return { d, t };
}
const errors = (m: ReturnType<typeof buildBeatMap>, t: (b: number) => number, beats: number) => {
  const zero = Math.round(beatIndex(m, t(0)));
  return Array.from({ length: beats }, (_, b) => Math.abs(beatTime(m, b + zero) - t(b)) * 1000);
};

describe("beat map", () => {
  it.each([
    { bpm: 126, coarse: 126.5, first: 0.31, pickup: 0 },
    { bpm: 127.37, coarse: 126, first: 2.05, pickup: 3 },
    { bpm: 96, coarse: 96.9, first: 0.02, pickup: 0 },
    { bpm: 172.5, coarse: 171, first: 1.111, pickup: 1 },
  ])("finds every beat and the 1 of a steady track ($bpm BPM)", (c) => {
    const { d, t } = song({ ...c, bars: 72 });
    const m = buildBeatMap(d, sr, c.coarse);
    expect(m.bpm).toBeCloseTo(c.bpm, 1);
    expect(Math.max(...errors(m, t, 72 * 4))).toBeLessThan(6);
    expect(((Math.round(beatIndex(m, t(0))) % 4) + 4) % 4).toBe(0); // the 1 is the 1
    const bar0 = Math.round(beatIndex(m, t(0)) / 4);
    expect((((bar0 - m.phrase) % 8) + 8) % 8).toBe(0); // phrases start with the song's sections
    expect(m.confidence).toBeGreaterThan(0.4);
  });
  it("follows a band that slowly speeds up and slows down", () => {
    const drift = (b: number) => 0.12 * Math.sin((b / 288) * 2 * Math.PI);
    const { d, t } = song({ bpm: 118, first: 0.4, bars: 72, drift });
    const m = buildBeatMap(d, sr, 118);
    expect(m.drift.length).toBeGreaterThan(0);
    const e = errors(m, t, 72 * 4).sort((a, b) => a - b);
    expect(e[Math.floor(e.length * 0.95)]).toBeLessThan(15);
  });
  it("uses the 1 set by hand", () => {
    const { d, t } = song({ bpm: 120, first: 0.25, bars: 40 });
    const m = buildBeatMap(d, sr, 120, t(2));
    expect(((Math.round(beatIndex(m, t(0))) % 4) + 4) % 4).toBe(2);
  });
  it("is honest about music without a beat", () => {
    let r = 1;
    const d = Float32Array.from(
      { length: sr * 60 },
      () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2,
    );
    expect(buildBeatMap(d, sr, 120).confidence).toBeLessThan(0.15);
  });
  it("converts both ways", () => {
    const m = {
      bpm: 100,
      grid: 1,
      drift: [0, 0.02, 0.05, 0.03],
      confidence: 1,
      bars: [],
      phrase: 0,
      loud: 1,
      duration: 60,
    };
    for (const b of [0, 3.5, 11, 23.25, 40]) expect(beatIndex(m, beatTime(m, b))).toBeCloseTo(b, 2);
  });
});
