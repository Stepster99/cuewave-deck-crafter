import { describe, expect, it } from "vitest";
import {
  layersFor,
  orderSongs,
  planCut,
  planTransition,
  stretch,
  suggestSongs,
} from "@/automix/plan";
import { camelot, keyRoot } from "@/audio/key";
import type { BeatMap } from "@/beats/beatmap";
import { loopBeats } from "@/beats/loops";
import { renderDrum, renderRiser, type Drum } from "@/beats/sounds";
import { bassStep, STYLES, styleFor } from "@/beats/styles";
import { nextPadMode } from "@/controls/modes";

const song = (id: number, bpm: number, key = "8A") => ({
  id,
  bpm,
  key,
  name: `${id}`,
  duration: 200,
  added: 0,
});
const map = (bars: number[], phrase = 0): BeatMap => ({
  bpm: 126,
  grid: 0,
  drift: [],
  confidence: 1,
  bars,
  phrase,
  loud: 1,
  duration: bars.length * 1.9,
});

describe("auto mix planning", () => {
  it("treats half and double tempo as equal", () => {
    expect(stretch(126, 128)).toBeCloseTo(1.587, 2);
    expect(stretch(64, 128)).toBeCloseTo(0, 6);
    expect(stretch(170, 86)).toBeCloseTo(1.176, 2);
  });
  it("sorts songs so that tempo and key change little", () => {
    const r = orderSongs([
      song(1, 124),
      song(2, 140),
      song(3, 126, "9A"),
      song(4, 132, "9A"),
      song(5, 125, "3B"),
    ]);
    expect(r.map((s) => s.id)).toEqual([1, 3, 5, 4, 2]);
  });
  it("suggests a matching chain without repeats", () => {
    const lib = Array.from({ length: 300 }, (_, i) => song(i, 80 + (i % 90), `${(i % 12) + 1}A`));
    const r = suggestSongs(lib, 8);
    expect(new Set(r.map((s) => s.id)).size).toBe(8);
    for (let i = 1; i < 8; i++) expect(Math.abs(stretch(r[i]!.bpm, r[i - 1]!.bpm))).toBeLessThan(6);
    expect(suggestSongs([], 8)).toEqual([]);
  });
  it("plays the strongest part in whole phrases", () => {
    // 2 bars of silence, intro, chorus from bar 42, outro; phrases start at bar 2
    const bars = Array.from({ length: 98 }, (_, b) =>
      b < 2 ? 0 : b < 18 ? 0.5 : b < 42 ? 0.7 : b < 82 ? 1 : 0.5,
    );
    const c = planCut(map(bars, 2), "short");
    expect(c.out - c.in).toBe(128);
    expect((c.in / 4 - 2) % 8).toBe(0);
    expect(c.in / 4).toBeGreaterThanOrEqual(34);
    expect(planCut(map(bars, 2), "full")).toEqual({ in: 8, out: 98 * 4 - 0 });
    const tiny = planCut(map([1, 1, 1, 1, 1, 1]), "medium");
    expect(tiny.out).toBeGreaterThan(tiny.in);
    expect(planCut(map([]), "short").out).toBeGreaterThan(0);
  });
  it("chooses the kind of transition", () => {
    const a = { bpm: 126, key: "8A", clear: true };
    expect(planTransition(a, { bpm: 128, key: "9A", clear: true }, 0)).toMatchObject({
      kind: "blend",
    });
    expect(planTransition(a, { bpm: 128, key: "3A", clear: true }, 0).kind).toBe("drop");
    expect(planTransition(a, { bpm: 100, key: "8A", clear: true }, 0)).toMatchObject({
      kind: "echo",
      pitch: 0,
    });
    expect(planTransition(a, { bpm: 126, key: "8A", clear: false }, 0).kind).toBe("echo");
  });
  it("leaves new songs and unclear beats alone", () => {
    const s = { bar: 20, since: 10, mixing: false, quiet: false, clear: true };
    expect(layersFor("off", s)).toEqual([]);
    expect(layersFor("full", { ...s, clear: false })).toEqual([]);
    expect(layersFor("full", { ...s, since: 2 })).toEqual([]);
    expect(layersFor("party", { ...s, quiet: true })).toContain("kick");
    expect(layersFor("party", s)).not.toContain("kick");
  });
});

describe("beats", () => {
  it("knows the tempo of loops", () => {
    expect(loopBeats(7.5, 128)).toMatchObject({ beats: 16, bpm: 128 });
    expect(loopBeats(10, 96)).toMatchObject({ beats: 16, bpm: 96 });
    expect(loopBeats(3.4286, 140)).toMatchObject({ beats: 8 });
    expect(loopBeats(5.1, 100).off).toBeGreaterThan(0.02); // not a loop
  });
  it("has complete patterns and a style for every tempo", () => {
    for (const s of STYLES) {
      for (const l of Object.values(s.layers))
        for (const [, p] of l) expect(p).toMatch(/^[xo.-]{16}$/);
      expect(s.bass).toHaveLength(16);
      expect(bassStep(s.bass, 0) ?? bassStep(s.bass, 2) ?? bassStep(s.bass, 3)).not.toBeNull();
    }
    expect([92, 126, 128, 140].map((b) => styleFor(b).id)).toEqual([
      "reggaeton",
      "house",
      "house",
      "dance",
    ]);
    expect(styleFor(63).id).toBe("house");
  });
  it("renders every sound clean", () => {
    const all: Drum[] = [
      "kick",
      "kickHard",
      "kick808",
      "kickSoft",
      "clap",
      "snare",
      "rim",
      "hat",
      "openHat",
      "ride",
      "shaker",
      "tamb",
      "bongoHi",
      "bongoLo",
      "cowbell",
      "bass",
      "crash",
      "impact",
      "airhorn",
      "siren",
      "crowd",
    ];
    for (const n of all) {
      const d = renderDrum(n, 44100);
      const peak = d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      expect(Number.isFinite(peak) && peak > 0.2 && peak <= 1, n).toBe(true);
      expect(Math.abs(d[d.length - 1]!), n).toBeLessThan(0.01);
    }
    expect(renderRiser(44100, 3.5)).toHaveLength(154350);
  });
  it("reads the root of a key and cycles the pad modes", () => {
    for (let pc = 0; pc < 12; pc++)
      expect([keyRoot(camelot(pc, true)), keyRoot(camelot(pc, false))]).toEqual([pc, pc]);
    expect(keyRoot("")).toBeNull();
    expect(nextPadMode(nextPadMode(nextPadMode("hotcue")))).toBe("hotcue");
  });
});
