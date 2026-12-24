import { describe, expect, it } from "vitest";
import { levelGain, measureLoudness, SILENT } from "@/audio/loudness";
import type { Track } from "@/library/db";
import {
  headline,
  judge,
  judgeEar,
  judgeTaps,
  moved,
  type Frame,
  type Result,
  type Try,
} from "@/trainer/judge";
import { CHECKS, lesson, LESSONS } from "@/trainer/lessons";
import { partner, pickPair } from "@/trainer/pair";

const LEN = 0.5; // 120 BPM
const base: Frame = {
  b: 0,
  playA: true,
  playB: true,
  volA: 0.9,
  volB: 0.9,
  loA: 0,
  loB: -24,
  xf: 0.5,
  off: 0,
  tempo: 0,
};
const film = (from: number, to: number, at: (b: number) => Partial<Frame>): Frame[] =>
  Array.from({ length: Math.round((to - from) / 0.04) + 1 }, (_, i) => {
    const b = from + i * 0.04;
    return { ...base, b, ...at(b) };
  });
const swap = (aAt: number, bAt: number, goal = 1) =>
  judge(
    lesson("schleife"),
    film(-8, 8, (b) => ({ loA: b < aAt ? 0 : -24, loB: b < bAt ? -24 : 0 })),
    LEN,
    goal,
  );
const oks = (r: Result) => r.chips.map((c) => c.ok);

describe("loudness", () => {
  const sine = (amp: number, sec = 4) =>
    Float32Array.from(
      { length: 44100 * sec },
      (_, i) => amp * Math.sin((i * 2 * Math.PI * 997) / 44100),
    );
  it("matches the reference: a full 997 Hz sine on both channels is 0 LUFS", () => {
    expect(measureLoudness(sine(1), 44100)).toBeCloseTo(0, 0);
    expect(measureLoudness(sine(0.1), 44100)).toBeCloseTo(-20, 0);
  });
  it("ignores quiet parts and silence", () => {
    const d = new Float32Array(44100 * 12);
    d.set(sine(0.1), 0);
    expect(measureLoudness(d, 44100)).toBeCloseTo(-20, 0);
    expect(measureLoudness(new Float32Array(44100), 44100)).toBe(SILENT);
    expect(measureLoudness(new Float32Array(10), 44100)).toBe(SILENT);
  });
  it("makes a loud and a quiet song equally loud, within limits", () => {
    const db = (v: number) => 20 * Math.log10(v);
    expect(-7 + db(levelGain(-7))).toBeCloseTo(-14 + db(levelGain(-14)), 6);
    expect(db(levelGain(-30))).toBeCloseTo(9, 6);
    expect(levelGain(undefined)).toBe(1);
    expect(levelGain(SILENT)).toBe(1);
  });
});

describe("trainer: judging", () => {
  it("bass swap on the beat is good", () => {
    const r = swap(0, 0);
    expect(r.ok).toBe(true);
    expect(r.value).toBeCloseTo(0, 1);
  });
  it("tells which hand was late or early", () => {
    const late = swap(4, 0);
    expect(late.ok).toBe(false);
    expect(late.value).toBeCloseTo(2, 1);
    expect(late.chips[0]?.text).toBe("2,0 s doppelt");
    expect(late.tip).toContain("Lied A war spät dran");
    expect(swap(0, -5).tip).toContain("LOW rechts kam zu früh");
    expect(swap(0, 5).tip).toContain("LOW rechts kam zu spät");
    expect(swap(0, 5).chips[0]?.text).toContain("ohne Bass");
    expect(swap(-5, 0).tip).toContain("LOW links war zu früh");
  });
  it("both hands together but at the wrong moment", () => {
    const r = swap(4, 4);
    expect(oks(r)).toEqual([true, false]);
    expect(r.tip).toContain("zu spät");
    expect(swap(4, 4, 2.5).ok).toBe(true); // easier goal
  });
  it("only one control moved is not a good try", () => {
    expect(swap(0, 99).ok).toBe(false);
    expect(swap(99, 0).ok).toBe(false);
  });
  it("in the song the crossfader has to go all the way", () => {
    const f = (to: number) =>
      film(-8, 24, (b) => ({
        loA: b < 0 ? 0 : -24,
        loB: b < 0 ? -24 : 0,
        xf: 0.5 + (to - 0.5) * Math.max(0, Math.min(1, (b - 8) / 8)),
      }));
    expect(judge(lesson("lied"), f(1), LEN, 1).ok).toBe(true);
    expect(judge(lesson("lied"), f(0.8), LEN, 1).tip).toContain("Crossfader");
  });
  it("LOW down and back", () => {
    const f = (down: number, up: number) =>
      film(-8, 24, (b) => ({ loA: b >= down && b < up ? -24 : 0 }));
    expect(judge(lesson("low"), f(0, 16), LEN, 1).ok).toBe(true);
    const r = judge(lesson("low"), f(0, 20), LEN, 1);
    expect(oks(r)).toEqual([true, false]);
    expect(r.tip).toContain("beim Zurückdrehen spät");
    expect(judge(lesson("low"), f(0, 99), LEN, 1).ok).toBe(false);
  });
  it("crossfade: even, rushed, not finished", () => {
    const f = (len: number, to = 1) =>
      film(-8, 20, (b) => ({ xf: to * Math.max(0, Math.min(1, b / len)) }));
    expect(judge(lesson("fader"), f(16), LEN, 15).value).toBeLessThan(1);
    expect(judge(lesson("fader"), f(16), LEN, 15).ok).toBe(true);
    const fast = judge(lesson("fader"), f(3), LEN, 15);
    expect(fast.ok).toBe(false);
    expect(fast.tip).toContain("zu schnell");
    expect(judge(lesson("fader"), f(16, 0.8), LEN, 15).tip).toContain("rechten Rand");
  });
  it("whole transition needs deck B running and in time", () => {
    const f = (more: Partial<Frame>) =>
      film(-8, 36, (b) => ({ xf: Math.max(0, Math.min(1, (b - 16) / 16)), ...more }));
    expect(judge(lesson("ganz"), f({}), LEN, 20).ok).toBe(true);
    expect(judge(lesson("ganz"), f({ off: 0.1 }), LEN, 20).tip).toContain("SYNC");
    const none = judge(lesson("ganz"), f({ playB: false, off: null }), LEN, 20);
    expect(none.ok).toBe(false);
    expect(none.tip).toContain("PLAY");
  });
  it("start on the beat, late and on another beat", () => {
    const f = (at: number) => film(-8, 6, (b) => ({ playB: b >= at }));
    expect(judge(lesson("start"), f(0), LEN, 100).ok).toBe(true);
    expect(judge(lesson("start"), f(0.4), LEN, 100).tip).toContain("Rhythmus");
    expect(judge(lesson("start"), f(2), LEN, 100).tip).toContain("anderer Schlag");
  });
  it("taps count when they always hit the same place, wherever the app has the 1", () => {
    const taps = (first: number, off = 0) =>
      Array.from({ length: 8 }, (_, i) => first + i * 4 + off);
    expect(judgeTaps(taps(32), LEN, 100)).toMatchObject({ ok: true, value: 0 });
    expect(judgeTaps(taps(32), LEN, 100).one).toBeUndefined();
    expect(judgeTaps(taps(33), LEN, 100)).toMatchObject({ ok: true, one: 1 });
    const late = judgeTaps(taps(32, 0.3), LEN, 100);
    expect(late.ok).toBe(false);
    expect(late.tip).toContain("zu spät");
    expect(judgeTaps([0, 4, 9, 14, 18, 20, 24, 28], LEN, 100).ok).toBe(false);
  });
  it("one or two basses", () => {
    const q = (wrong: number) =>
      Array.from({ length: 8 }, (_, i) => ({
        two: i % 2 === 0,
        said: (i % 2 === 0) !== i < wrong,
      }));
    expect(judgeEar(q(0), 2).ok).toBe(true);
    expect(judgeEar(q(1), 2).ok).toBe(true);
    expect(judgeEar(q(3), 2)).toMatchObject({ ok: false, value: 3 });
  });
  it("standing still is a missed chance, not a bad try", () => {
    expect(moved(film(-8, 8, () => ({})))).toBe(false);
    expect(moved(film(-8, 8, (b) => ({ loA: b < 3 ? 0 : -24 })))).toBe(true);
  });
});

describe("trainer: feedback", () => {
  const t = (...v: number[]): Try[] => v.map((x) => ({ v: x, ok: x < 1, d: "heute" }));
  it("stays honest and points at the own best", () => {
    expect(headline(t(5), 0, 5)).toContain("Guter Anfang");
    expect(headline(t(5, 3), 0, 5)).toContain("bester Versuch heute");
    expect(headline(t(5, 2, 4, 3), 0, 5)).toContain("besser als eben");
    expect(headline(t(5, 2, 4), 0, 5)).toContain("Versuch 2 war schon besser");
    expect(headline(t(5, 0.5), 1, 5)).toBe("Guter Versuch!");
    expect(headline(t(5, 0.5), 5, 5)).toBe("Übung geschafft!");
  });
  it("does not compare with other days", () => {
    const old: Try = { v: 0.2, ok: true, d: "gestern" };
    expect(headline([old, ...t(5)], 1, 5)).toContain("Guter Anfang");
  });
});

describe("trainer: lessons and songs", () => {
  it("has 16 exercises, 9 of them built, each with everything it needs", () => {
    expect(LESSONS).toHaveLength(16);
    const built = LESSONS.filter((l) => l.kind);
    expect(built).toHaveLength(9);
    for (const l of built) {
      expect(l.why && l.task && l.measure).toBeTruthy();
      expect(l.setup.every((c) => c in CHECKS)).toBe(true);
      if (l.easier) expect(lesson(l.easier).kind).toBeTruthy();
    }
  });
  const track = (id: number, bpm: number, key: string, duration = 240): Track => ({
    id,
    name: `L${id}`,
    bpm,
    key,
    duration,
    grid: 0,
    added: 0,
  });
  it("finds a partner by key first, then tempo, never too far or too short", () => {
    const a = track(1, 124, "8A");
    const all = [
      a,
      track(2, 124, "3B"),
      track(3, 128, "8A"),
      track(4, 90, "8A"),
      track(5, 124, "8A", 20),
    ];
    expect(partner(all, a, 8)?.id).toBe(3);
    expect(partner([a, track(4, 90, "8A")], a, 8)).toBeNull();
    const p = pickPair(all, 8, () => 0);
    expect(p?.map((t) => t.id)).toEqual([1, 3]);
    // a song without a partner in key comes last
    expect(pickPair([track(9, 124, "3B"), ...all.slice(2, 3), a], 8, () => 0)?.[0].id).toBe(3);
    expect(pickPair([track(9, 124, "3B"), a], 8, () => 0)?.map((t) => t.id)).toEqual([9, 1]);
    expect(pickPair([], 8)).toBeNull();
  });
});
