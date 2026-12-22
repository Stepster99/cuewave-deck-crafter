import { describe, expect, it } from "vitest";
import { computePeaks, detectBeatOffset, detectBPM } from "@/audio/analysis";
import { beatOffset, cueMixGains, echoOutDeck, snapToBeat, echoDelay, faderGain, filterSetting, phaseShift, syncPitch, xfadeGains } from "@/audio/math";
import { posToValue, valueToPos } from "@/controls/defs";
import { absValue, assign, learnMode, ledMessage, parseMidi, relDelta } from "@/midi/mapping";

describe("quantize and beat display", () => {
  it("snaps to the nearest beat of the grid", () => {
    expect(snapToBeat(1.12, 0.5, 0.1)).toBeCloseTo(1.1, 6);
    expect(snapToBeat(1.4, 0.5, 0.1)).toBeCloseTo(1.6, 6);
    expect(snapToBeat(0.01, 0.5, 0.1)).toBeCloseTo(0.1, 6);
    expect(snapToBeat(1.23, 0)).toBe(1.23);
  });
  it("says how far ahead or behind the beats are", () => {
    expect(beatOffset(1.0, 0.5, 0, 2.0, 0.5, 0)).toBeCloseTo(0, 6);
    expect(beatOffset(1.03, 0.5, 0, 2.0, 0.5, 0)).toBeCloseTo(0.03, 6);
    expect(beatOffset(0.98, 0.5, 0, 2.0, 0.5, 0)).toBeCloseTo(-0.02, 6);
  });
});

describe("crossfader curves", () => {
  it("soft keeps constant power, eases the ends and is gentler than normal near the edge", () => {
    for (const v of [0, 0.2, 0.5, 0.8, 1]) {
      const g = xfadeGains(v, "soft");
      expect(g.a * g.a + g.b * g.b).toBeCloseTo(1, 6);
    }
    expect(xfadeGains(0.1, "soft").b).toBeLessThan(xfadeGains(0.1, "normal").b);
    expect(xfadeGains(0.5, "soft").a).toBeCloseTo(Math.SQRT1_2, 6);
  });
  it("cut keeps both decks at full volume until the edge", () => {
    expect(xfadeGains(0.5, "cut")).toEqual({ a: 1, b: 1 });
    expect(xfadeGains(0, "cut")).toEqual({ a: 1, b: 0 });
    expect(xfadeGains(1, "cut")).toEqual({ a: 0, b: 1 });
  });
});

describe("mixer curves", () => {
  it("crossfader is constant power", () => {
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      const g = xfadeGains(v);
      expect(g.a ** 2 + g.b ** 2).toBeCloseTo(1, 6);
    }
    expect(xfadeGains(0)).toMatchObject({ a: 1 });
    expect(xfadeGains(0).b).toBeCloseTo(0, 6);
    expect(xfadeGains(1).a).toBeCloseTo(0, 6);
  });

  it("headphone mix is constant power from cue to master", () => {
    expect(cueMixGains(0)).toEqual({ cue: 1, master: 0 });
    const mid = cueMixGains(0.5);
    expect(mid.cue ** 2 + mid.master ** 2).toBeCloseTo(1, 6);
    expect(cueMixGains(1).master).toBeCloseTo(1, 6);
  });

  it("channel fader is quadratic", () => {
    expect(faderGain(0.5)).toBe(0.25);
    expect(faderGain(1)).toBe(1);
  });

  it("EQ runs −24 dB … +6 dB with 0 dB in the centre", () => {
    expect(posToValue("A.hi", 0)).toBe(-24);
    expect(posToValue("A.hi", 0.5)).toBe(0);
    expect(posToValue("A.hi", 1)).toBe(6);
    expect(valueToPos("A.lo", 0)).toBe(0.5);
    expect(valueToPos("A.lo", -12)).toBeCloseTo(0.25, 6);
  });

  it("filter: left low-pass, right high-pass, centre off", () => {
    expect(filterSetting(0).type).toBe("allpass");
    expect(filterSetting(-0.5).type).toBe("lowpass");
    expect(filterSetting(0.5).type).toBe("highpass");
    expect(filterSetting(-1)).toMatchObject({ frequency: 200 });
    expect(filterSetting(1)).toMatchObject({ frequency: 8000 });
  });

  it("echo delay is 3/4 beat", () => {
    expect(echoDelay(0.5, 1)).toBeCloseTo(0.375, 6); // 120 BPM
  });
});

describe("sync", () => {
  it("matches tempo within ±8 %", () => {
    expect(syncPitch(120, 126)).toBeCloseTo(5, 6);
    expect(syncPitch(100, 140)).toBe(8);
    expect(syncPitch(140, 100)).toBe(-8);
  });
  it("shifts by the shortest way to the other deck's beat phase", () => {
    expect(phaseShift(1.0, 0.5, 2.1, 0.5)).toBeCloseTo(0.1, 6);
    expect(phaseShift(1.0, 0.5, 2.4, 0.5)).toBeCloseTo(-0.1, 6);
  });
  it("uses each track's beat grid", () => {
    // other deck's first beat at 0.2 s, so at 2.2 s it is exactly on a beat; own deck is on a beat at 1.0
    expect(phaseShift(1.0, 0.5, 2.2, 0.5, 0, 0.2)).toBeCloseTo(0, 6);
    expect(phaseShift(1.1, 0.5, 2.2, 0.5, 0, 0.2)).toBeCloseTo(-0.1, 6);
  });
});

describe("analysis", () => {
  const sr = 22050;
  const clickTrack = (bpm: number, seconds: number) => {
    const d = new Float32Array(sr * seconds);
    const beat = (60 / bpm) * sr;
    for (let b = 0; b * beat < d.length; b++) {
      const at = Math.round(b * beat);
      for (let i = 0; i < 800 && at + i < d.length; i++)
        d[at + i] = Math.sin(i * 0.3) * Math.exp(-i / 150);
    }
    return d;
  };

  it("detects the tempo of a 128 BPM track", () => {
    expect(detectBPM(clickTrack(128, 100), sr, 100)).toBeCloseTo(128, 0);
  });
  it("folds slow tempos into 85–175 BPM", () => {
    const bpm = detectBPM(clickTrack(75, 100), sr, 100);
    expect(bpm).toBeGreaterThanOrEqual(85);
    expect(bpm).toBeLessThanOrEqual(175);
  });
  it("finds where the first beat sits (beat grid)", () => {
    const shifted = (off: number) => {
      const src = clickTrack(128, 100);
      const d = new Float32Array(src.length);
      d.set(src.subarray(0, src.length - Math.round(off * sr)), Math.round(off * sr));
      return d;
    };
    for (const off of [0.1, 0.3]) expect(Math.abs(detectBeatOffset(shifted(off), sr, 100, 128) - off)).toBeLessThan(0.015);
  });
  it("computes 1200 waveform peaks", () => {
    const p = computePeaks(clickTrack(120, 30));
    expect(p.length).toBe(1200);
    expect(Math.max(...p)).toBeGreaterThan(0.5);
  });
});

describe("MIDI mapping", () => {
  it("parses note, CC and 14-bit pitch bend", () => {
    expect(parseMidi([0x90, 11, 127])).toMatchObject({ key: "note:0:11", val: 127 });
    expect(parseMidi([0x81, 11, 64])).toMatchObject({ key: "note:1:11", val: 0 });
    expect(parseMidi([0xb2, 7, 100])).toMatchObject({ key: "cc:2:7", val: 100 });
    expect(parseMidi([0xe0, 0, 64])).toMatchObject({ key: "pb:0:0", val: 64 });
    expect(parseMidi([0xf8])).toBeNull();
  });

  it("picks button / abs / relative when learning", () => {
    expect(learnMode("A.play", "note", 127)).toBe("button");
    expect(learnMode("A.vol", "cc", 80)).toBe("abs");
    expect(learnMode("A.jog", "cc", 1)).toBe("relative");
    expect(learnMode("lib.scroll", "cc", 127)).toBe("relative");
    expect(learnMode("A.pitch", "pb", 64)).toBe("abs");
  });

  it("keeps one source per axis but several per button", () => {
    let m = assign({}, "cc:0:1", "A.vol", "abs");
    m = assign(m, "cc:0:2", "A.vol", "abs");
    expect(Object.keys(m)).toEqual(["cc:0:2"]);
    m = assign(m, "note:0:1", "A.play", "button");
    m = assign(m, "note:0:2", "A.play", "button");
    expect(Object.keys(m).length).toBe(3);
  });

  it("scales absolute values with a centre detent", () => {
    expect(absValue("A.hi", 0)).toBe(-24);
    expect(absValue("A.hi", 64)).toBe(0);
    expect(absValue("A.hi", 127)).toBe(6);
    expect(absValue("A.pitch", 0)).toBe(-8);
    expect(absValue("A.pitch", 63)).toBe(0);
    expect(absValue("A.pitch", 127)).toBe(8);
    expect(absValue("A.vol", 127)).toBe(1);
    expect(absValue("xfader", 0)).toBe(0);
  });

  it("reads relative encoders and builds LED messages", () => {
    expect(relDelta(1)).toBe(1);
    expect(relDelta(127)).toBe(-1);
    expect(ledMessage("note:1:11", true)).toEqual([0x91, 11, 127]);
    expect(ledMessage("cc:0:5", false)).toEqual([0xb0, 5, 0]);
    expect(ledMessage("pb:0:0", true)).toBeNull();
  });
});

describe("Fade FX echo-out", () => {
  it("picks the deck that goes out", () => {
    expect(echoOutDeck({ A: true, B: false }, 0.9)).toBe("A");
    expect(echoOutDeck({ A: false, B: true }, 0.1)).toBe("B");
    expect(echoOutDeck({ A: true, B: true }, 0.2)).toBe("A");
    expect(echoOutDeck({ A: true, B: true }, 0.8)).toBe("B");
    expect(echoOutDeck({ A: false, B: false }, 0.5)).toBeNull();
  });
});
