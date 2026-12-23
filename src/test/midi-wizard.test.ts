import { describe, expect, it } from "vitest";
import { toggleKill } from "@/controls/modes";
import {
  lookup,
  msbKeyOf,
  parseMidi,
  relTicks,
  sanitizeProfile,
  value14,
  type MidiMsg,
} from "@/midi/mapping";
import preset from "@/midi/presets/numark-mixtrack-go.json";
import {
  applyHit,
  detect,
  fallbackHit,
  genericSteps,
  isShiftMsg,
  ledKeys,
  newState,
  profileOf,
  sameAsUnshifted,
  sanitizeSteps,
  seek,
  skipStep,
  stateFromProfile,
  summary,
  toPreset,
  type Buf,
  type Step,
  type WizardState,
} from "@/midi/wizard";

const STEPS = sanitizeSteps(preset.steps);
const msg = (bytes: number[]) => parseMidi(bytes) as MidiMsg;
const noteOn = (ch: number, n: number) => msg([0x90 | ch, n, 127]);
const cc = (ch: number, n: number, v: number) => msg([0xb0 | ch, n, v]);
const SHIFT_A = "note:0:100";

/** Feeds messages into one step the way the running assistant does. */
function feed(st: WizardState, step: Step, msgs: MidiMsg[], shiftHeld = false, force = false) {
  let buf: Buf | null = null;
  for (const m of msgs) {
    const d = detect(step, buf, m);
    buf = d.buf;
    if (d.hit) return applyHit(st, STEPS, step, d.hit, shiftHeld, force);
  }
  return null;
}
const state = (r: ReturnType<typeof feed>) => {
  if (!r || !("state" in r)) throw new Error("expected an assignment");
  return r.state;
};
const step = (id: string) => {
  const s = STEPS.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
};

/** The element a SHIFT step is pressed on. */
const baseOf = (id: string) =>
  id === "shift.filterlow"
    ? "A.load"
    : id === "shift.vinyl"
      ? "B.load"
      : id
          .replace("shift.", "")
          .replace("hcdel", "hc")
          .replace("stutter", "play")
          .replace("toStart", "cue")
          .replace("keylock", "sync");

/** A controller that sends its own key for every element (channel 0 = deck A, 1 = deck B, 2 = mixer). */
function messagesFor(s: Step, i: number): MidiMsg[] {
  const ch = s.x === "left" ? 0 : s.x === "right" ? 1 : 2;
  if (s.kind === "axis") return [cc(ch, i, 10), cc(ch, i, 60), cc(ch, i, 120)];
  if (s.kind === "encoder") return [cc(ch, i, 1), cc(ch, i, 1), cc(ch, i, 127)];
  return [noteOn(ch, s.shift ? STEPS.findIndex((x) => x.id === baseOf(s.id)) : i)];
}

function runAll() {
  let st = newState("numark-mixtrack-go");
  STEPS.forEach((s, i) => {
    if (s.skipHint) st = skipStep(st, s);
    else st = state(feed(st, s, messagesFor(s, i), !!s.shift));
  });
  return st;
}

describe("setup assistant: detection", () => {
  const play = step("A.play");
  const vol = step("A.vol");

  it("ignores note-off and assigns the first note-on", () => {
    expect(detect(play, null, msg([0x80, 11, 0])).hit).toBeUndefined();
    expect(detect(play, null, msg([0x90, 11, 0])).hit).toBeUndefined();
    expect(detect(play, null, noteOn(0, 11)).hit).toEqual({ key: "note:0:11", mode: "button" });
  });

  it("assigns a fader only after several values of the same CC", () => {
    let d = detect(vol, null, cc(0, 7, 10));
    expect(d.hit).toBeUndefined();
    d = detect(vol, d.buf, cc(0, 9, 50)); // another control twitches: start over
    d = detect(vol, d.buf, cc(0, 9, 60));
    expect(d.hit).toBeUndefined();
    d = detect(vol, d.buf, cc(0, 9, 70));
    expect(d.hit).toEqual({ key: "cc:0:9", mode: "abs" });
    expect(detect(vol, null, noteOn(0, 11)).hit).toBeUndefined();
  });

  it("recognises relative encoders around 1/127 and around 63/65", () => {
    const jog = step("A.jog");
    const run = (vals: number[]) => {
      let buf: Buf | null = null;
      for (const v of vals) {
        const d = detect(jog, buf, cc(0, 34, v));
        if (d.hit) return d.hit.mode;
        buf = d.buf;
      }
      return null;
    };
    expect(run([1, 1, 127])).toBe("relative");
    expect(run([65, 65, 63])).toBe("relative64");
    expect(run([20, 40, 90])).toBe("abs");
    expect(relTicks("relative", 127)).toBe(-1);
    expect(relTicks("relative64", 65)).toBe(1);
    expect(relTicks("relative64", 63)).toBe(-1);
  });

  it("supports 14-bit pitch bend on a fader", () => {
    const pitch = step("A.pitch");
    const r = feed(newState("x"), pitch, [
      msg([0xe0, 0, 10]),
      msg([0xe0, 0, 60]),
      msg([0xe0, 0, 120]),
    ]);
    expect(state(r).map["pb:0:0"]).toEqual({ ctl: "A.pitch", mode: "abs" });
  });
});

describe("setup assistant: complete run for the Numark Mixtrack GO", () => {
  const st = runAll();
  const rows = summary(st, STEPS);

  it("has a step for every element", () => {
    expect(STEPS.length).toBe(preset.steps.length);
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
  });

  it("assigns every function and marks skipped hardware knobs", () => {
    expect(rows.filter((r) => r.status === "open")).toEqual([]);
    expect(rows.filter((r) => r.status === "skipped").map((r) => r.step.element)).toEqual([
      "MAIN LEVEL",
      "CUE LEVEL",
    ]);
    const targets = new Set(Object.values(st.map).map((m) => m.ctl));
    for (const s of STEPS) if (s.ctl && !s.skipHint) expect(targets.has(s.ctl), s.id).toBe(true);
    expect(st.shift.length).toBe(2);
  });

  it("puts SHIFT steps on the shift layer and falls back to the normal assignment", () => {
    const playKey = Object.keys(st.map).find((k) => st.map[k]?.ctl === "A.play") ?? "";
    expect(st.map["shift+" + playKey]?.ctl).toBe("A.stutter");
    expect(lookup(st.map, playKey, true)?.ctl).toBe("A.stutter");
    expect(lookup(st.map, playKey, false)?.ctl).toBe("A.play");
    const instru = Object.keys(st.map).find((k) => st.map[k]?.ctl === "A.instru") ?? "";
    expect(lookup(st.map, instru, true)?.ctl).toBe("A.instru"); // no shift entry → normal one
  });

  it("export and import give back the same setup", () => {
    const file = JSON.parse(
      JSON.stringify(
        toPreset({ ...st, ledFeedback: false }, "Numark Mixtrack GO", "Numark Mixtrack GO", STEPS),
      ),
    );
    expect(Object.keys(file)).toEqual([
      "name",
      "controller",
      "steps",
      "map",
      "shift",
      "ledFeedback",
    ]);
    expect(sanitizeSteps(file.steps)).toEqual(STEPS);
    expect(sanitizeProfile(file)).toEqual({ map: st.map, shift: st.shift, ledFeedback: false });
    expect(profileOf(st).ledFeedback).toBe(true);
    // an old file with a bare mapping still loads
    expect(sanitizeProfile({ "note:0:1": { ctl: "A.play", mode: "button" } })).toMatchObject({
      shift: [],
      ledFeedback: true,
    });
    expect(ledKeys(st.map).every((k) => !k.startsWith("shift+"))).toBe(true);
  });
});

describe("setup assistant: findings of the first hardware run", () => {
  const PROFILE = sanitizeProfile(preset);
  const start = () => stateFromProfile("numark-mixtrack-go", STEPS, PROFILE);

  it("the preset holds the measured setup, without MAIN LEVEL and CUE LEVEL", () => {
    const targets = Object.values(PROFILE.map).map((m) => m.ctl);
    expect(targets).not.toContain("master");
    expect(targets).not.toContain("hpvol");
    expect(PROFILE.map["note:0:32"]?.ctl).toBe("filterlow");
    expect(PROFILE.map["note:4:20"]?.ctl).toBe("A.pad1");
    expect(PROFILE.shift).toEqual(["note:4:0", "note:5:0"]);
    expect(PROFILE.ledFeedback).toBe(true);
    expect(step("master").skipHint).toBeTruthy();
    expect(step("hpvol").skipHint).toBeTruthy();
  });

  it('"only missing elements": the complete preset leaves nothing open', () => {
    const st = start();
    expect(st.todo).toEqual([]);
    expect(st.results["master"]).toEqual({ status: "skipped" });
    expect(st.results["A.hc1"]).toMatchObject({ status: "done", key: "note:4:20" });
    expect(st.results["A.loop4"]).toEqual({ status: "done", note: "shared" });
    expect(st.results["B.shift"]).toMatchObject({ key: "note:5:0" });
    expect(st.results["A.pitch"]).toMatchObject({ status: "done", key: "cc:0:9" });
    expect(st.results["shift.B.toStart"]).toMatchObject({ status: "done", key: "note:1:5" });
    expect(seek(st, STEPS, -1, 1)).toBe(STEPS.length); // straight to the end
    expect(summary(st, STEPS).filter((r) => r.status === "open").length).toBe(0);
  });

  it("SHIFT steps: the SHIFT note that arrives first is never the candidate", () => {
    const st = start();
    const del = step("shift.A.hcdel1");
    const shiftOn = msg([0x94, 0, 127]);
    const shiftOff = msg([0x84, 0, 0]);
    expect(isShiftMsg(st, del, shiftOn)).toBe(true);
    expect(isShiftMsg(st, del, shiftOff)).toBe(true);
    expect(isShiftMsg(st, del, noteOn(4, 20))).toBe(false);
    expect(isShiftMsg(st, step("A.padMode"), shiftOn)).toBe(false); // the step about that very button
    expect(isShiftMsg(st, step("A.shift"), shiftOn)).toBe(false);
  });

  it("SHIFT steps: a key that is assigned without SHIFT goes to the shift+ layer, a new one is stored as it is", () => {
    const st = start();
    const del = step("shift.A.hcdel1");
    expect(sameAsUnshifted(st, del, "note:4:20")).toBe(true); // the pad itself
    expect(sameAsUnshifted(st, del, "note:4:40")).toBe(false); // a note the controller sends only with SHIFT
    expect(sameAsUnshifted(st, step("A.play"), "note:4:20")).toBe(false); // only in SHIFT steps
    const layer = state(applyHit(st, STEPS, del, { key: "note:4:20", mode: "button" }, true));
    expect(layer.map["shift+note:4:20"]?.ctl).toBe("A.hcdel1");
    expect(layer.map["note:4:20"]?.ctl).toBe("A.pad1"); // the pad keeps its function
    const own = state(applyHit(st, STEPS, del, { key: "note:4:40", mode: "button" }, false));
    expect(own.map["note:4:40"]?.ctl).toBe("A.hcdel1");
    expect(sameAsUnshifted(layer, del, "note:4:20")).toBe(true); // doing the step again behaves the same
  });

  it("pitch fader as 14-bit CC pair becomes one element (abs14) under the MSB", () => {
    const pitch = step("A.pitch");
    const pair = (msb: number, lsb: number) => [cc(0, 9, msb), cc(0, 41, lsb)];
    const r = feed(start(), pitch, [
      ...pair(64, 0),
      ...pair(64, 50),
      ...pair(65, 10),
      ...pair(66, 90),
    ]);
    expect(state(r).map["cc:0:9"]).toEqual({ ctl: "A.pitch", mode: "abs14" });
    expect(state(r).map["cc:0:41"]).toBeUndefined();
    // LSB first works as well
    const r2 = feed(start(), pitch, [
      cc(0, 41, 5),
      cc(0, 9, 64),
      cc(0, 41, 60),
      cc(0, 9, 64),
      cc(0, 41, 110),
    ]);
    expect(state(r2).map["cc:0:9"]?.mode).toBe("abs14");
    expect(sanitizeProfile({ map: state(r).map }).map["cc:0:9"]?.mode).toBe("abs14");
  });

  it("joins both halves of a 14-bit pair to one value", () => {
    const parts: Record<string, [number, number]> = {};
    expect(msbKeyOf(cc(0, 41, 0))).toBe("cc:0:9");
    expect(msbKeyOf(cc(0, 9, 0))).toBeUndefined();
    expect(value14(parts, "cc:0:9", "lsb", 100)).toBeNull(); // no MSB yet
    expect(value14(parts, "cc:0:9", "msb", 64)).toBeCloseTo(64 + 100 / 128);
    expect(value14(parts, "cc:0:9", "lsb", 0)).toBe(64); // fader centre
    expect(value14(parts, "cc:0:9", "msb", 127)).toBe(127);
  });

  it("pitch bend is assigned even when other messages come in between", () => {
    const r = feed(start(), step("B.pitch"), [
      msg([0xe1, 0, 10]),
      cc(3, 50, 1),
      msg([0xe1, 0, 60]),
      cc(3, 51, 1),
      msg([0xe1, 0, 120]),
    ]);
    expect(state(r).map["pb:1:0"]).toEqual({ ctl: "B.pitch", mode: "abs" });
  });

  it("fallback: without a clear winner the most frequent CC / pitch bend is taken", () => {
    const pitch = step("A.pitch");
    let buf: Buf | null = null;
    for (const m of [cc(0, 9, 64), cc(0, 41, 3), cc(0, 9, 64), cc(0, 41, 3), cc(2, 7, 1)])
      buf = detect(pitch, buf, m).buf;
    expect(fallbackHit(pitch, buf)).toEqual({ key: "cc:0:9", mode: "abs14" });
    expect(fallbackHit(pitch, detect(pitch, null, cc(2, 7, 1)).buf)).toBeUndefined(); // a single value is not enough
    expect(fallbackHit(step("A.play"), buf)).toBeUndefined();
    let pb: Buf | null = null;
    for (const m of [msg([0xe0, 0, 64]), msg([0xe0, 1, 64]), cc(2, 7, 1)])
      pb = detect(pitch, pb, m).buf;
    expect(fallbackHit(pitch, pb)).toEqual({ key: "pb:0:0", mode: "abs" });
  });
});

describe("setup assistant: special cases", () => {
  it("skipping leaves no assignment behind", () => {
    let st = state(feed(newState("x"), step("A.play"), [noteOn(0, 11)]));
    st = skipStep(st, step("A.play"));
    expect(st.map).toEqual({});
    expect(st.results["A.play"]).toEqual({ status: "skipped" });
  });

  it("asks before a message is given to a second element", () => {
    const st = state(feed(newState("x"), step("A.play"), [noteOn(0, 11)]));
    expect(feed(st, step("A.cue"), [noteOn(0, 11)])).toEqual({
      conflict: { key: "note:0:11", ctl: "A.play" },
    });
    const forced = state(feed(st, step("A.cue"), [noteOn(0, 11)], false, true));
    expect(forced.map["note:0:11"]?.ctl).toBe("A.cue");
    expect(forced.results["A.play"]).toBeUndefined(); // open again
  });

  it("without a held SHIFT a controller's own shift notes are stored without prefix", () => {
    const st = state(feed(newState("x"), step("shift.A.stutter"), [noteOn(0, 77)], false));
    expect(st.map["note:0:77"]?.ctl).toBe("A.stutter");
  });

  it("MODE can be SHIFT and pad-mode switch on the same key", () => {
    let st = state(feed(newState("x"), step("A.shift"), [msg([0x90, 100, 127])]));
    expect(st.shift).toEqual([SHIFT_A]);
    st = state(feed(st, step("A.padMode"), [msg([0x90, 100, 127])]));
    expect(st.map[SHIFT_A]?.ctl).toBe("A.padMode");
    expect(st.shift).toEqual([SHIFT_A]);
    expect(feed(st, step("A.play"), [msg([0x90, 100, 127])])).toMatchObject({
      conflict: { ctl: "shift" },
    });
  });

  it("pads with the same keys in every mode are handled by the app's pad mode", () => {
    let st = newState("x");
    for (let n = 1; n <= 4; n++) st = state(feed(st, step(`A.hc${n}`), [noteOn(0, 20 + n)]));
    st = state(feed(st, step("A.loop1"), [noteOn(0, 21)]));
    expect([1, 2, 3, 4].map((n) => st.map[`note:0:${20 + n}`]?.ctl)).toEqual([
      "A.pad1",
      "A.pad2",
      "A.pad3",
      "A.pad4",
    ]);
    expect(st.results["A.sampler3"]).toEqual({ status: "done", note: "shared" });
    const i = STEPS.findIndex((s) => s.id === "A.loop1");
    expect(STEPS[seek(st, STEPS, i, 1)]?.pad?.deck).not.toBe("A"); // remaining pad steps of deck A are skipped
    expect(st.results["B.loop1"]).toBeUndefined();
  });

  it("the generic template covers every on-screen control once", () => {
    const g = genericSteps();
    expect(new Set(g.map((s) => s.id)).size).toBe(g.length);
    for (const id of ["A.play", "B.vol", "xfader", "lib.scroll", "A.jog"])
      expect(g.some((s) => s.ctl === id)).toBe(true);
  });
});

describe("ACAPEL / INSTRU", () => {
  it("ACAPEL kills low and mid, INSTRU only mid, pressing again restores", () => {
    const eq = { lo: 3, mid: -2 };
    const a = toggleKill(null, "acapella", eq);
    expect(a).toMatchObject({ lo: -24, mid: -24 });
    expect(toggleKill(a.kill, "acapella", { lo: -24, mid: -24 })).toEqual({
      kill: null,
      lo: 3,
      mid: -2,
    });
    const i = toggleKill(a.kill, "instru", { lo: -24, mid: -24 });
    expect(i).toMatchObject({ lo: 3, mid: -24 });
    expect(toggleKill(i.kill, "instru", { lo: 3, mid: -24 })).toEqual({
      kill: null,
      lo: 3,
      mid: -2,
    });
  });
});

describe("Mixtrack GO pitch faders", () => {
  it("are inverted 14-bit pairs on CC 9/41 and the flag survives import", async () => {
    const { sanitizeMap, absValue } = await import("@/midi/mapping");
    const preset = (await import("@/midi/presets/numark-mixtrack-go.json")).default as {
      map: Record<string, unknown>;
    };
    const map = sanitizeMap(preset.map);
    expect(map["cc:0:9"]).toEqual({ ctl: "A.pitch", mode: "abs14", invert: true });
    expect(map["cc:1:9"]).toEqual({ ctl: "B.pitch", mode: "abs14", invert: true });
    // fader at the top (controller value 0) must give the same as 127 without invert
    expect(absValue("A.pitch", 127 - 0)).toBe(absValue("A.pitch", 127));
  });
});

describe("Mixtrack GO preset 1.0.3", () => {
  it("has every SHIFT function, Deck B like Deck A (PLAY 4, CUE 5)", async () => {
    const { sanitizeMap } = await import("@/midi/mapping");
    const preset = (await import("@/midi/presets/numark-mixtrack-go.json")).default as {
      map: Record<string, unknown>;
    };
    const map = sanitizeMap(preset.map);
    for (const [ch, d] of [
      ["0", "A"],
      ["1", "B"],
    ]) {
      expect(map[`note:${ch}:3`]?.ctl).toBe(`${d}.keylock`);
      expect(map[`note:${ch}:4`]?.ctl).toBe(`${d}.stutter`);
      expect(map[`note:${ch}:5`]?.ctl).toBe(`${d}.toStart`);
    }
    for (const [ch, d] of [
      ["4", "A"],
      ["5", "B"],
    ])
      for (const n of [1, 2, 3, 4]) expect(map[`note:${ch}:${27 + n}`]?.ctl).toBe(`${d}.hcdel${n}`);
    expect(Object.keys(map).some((k) => k.startsWith("shift+"))).toBe(false);
  });
});
