import { describe, expect, it } from "vitest";
import { toggleKill } from "@/controls/modes";
import { lookup, parseMidi, relTicks, sanitizeProfile, type MidiMsg } from "@/midi/mapping";
import preset from "@/midi/presets/numark-mixtrack-go.json";
import {
  applyHit, detect, genericSteps, ledKeys, newState, profileOf, sanitizeSteps, seek, skipStep, summary,
  toPreset, type Buf, type Step, type WizardState,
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
  id === "shift.filterlow" ? "A.load" : id === "shift.vinyl" ? "B.load"
    : id.replace("shift.", "").replace("hcdel", "hc").replace("stutter", "play").replace("toStart", "cue").replace("keylock", "sync");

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
    if (s.hardware) st = skipStep(st, s);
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
    const r = feed(newState("x"), pitch, [msg([0xe0, 0, 10]), msg([0xe0, 0, 60]), msg([0xe0, 0, 120])]);
    expect(state(r).map["pb:0:0"]).toEqual({ ctl: "A.pitch", mode: "abs" });
  });
});

describe("setup assistant: complete run for the Numark Mixtrack GO", () => {
  const st = runAll();
  const rows = summary(st, STEPS);

  it("has a step for every element and no invented MIDI numbers in the preset", () => {
    expect(STEPS.length).toBe(preset.steps.length);
    expect(preset.map).toEqual({});
    expect(preset.shift).toEqual([]);
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
  });

  it("assigns every function and marks skipped hardware knobs", () => {
    expect(rows.filter((r) => r.status === "open")).toEqual([]);
    expect(rows.filter((r) => r.status === "skipped").map((r) => r.step.element)).toEqual(["MAIN LEVEL", "CUE LEVEL"]);
    const targets = new Set(Object.values(st.map).map((m) => m.ctl));
    for (const s of STEPS) if (s.ctl && !s.hardware) expect(targets.has(s.ctl), s.id).toBe(true);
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
    const file = JSON.parse(JSON.stringify(toPreset({ ...st, ledFeedback: false }, "Numark Mixtrack GO", "Numark Mixtrack GO", STEPS)));
    expect(Object.keys(file)).toEqual(["name", "controller", "steps", "map", "shift", "ledFeedback"]);
    expect(sanitizeSteps(file.steps)).toEqual(STEPS);
    expect(sanitizeProfile(file)).toEqual({ map: st.map, shift: st.shift, ledFeedback: false });
    expect(profileOf(st).ledFeedback).toBe(true);
    // an old file with a bare mapping still loads
    expect(sanitizeProfile({ "note:0:1": { ctl: "A.play", mode: "button" } })).toMatchObject({ shift: [], ledFeedback: true });
    expect(ledKeys(st.map).every((k) => !k.startsWith("shift+"))).toBe(true);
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
    expect(feed(st, step("A.cue"), [noteOn(0, 11)])).toEqual({ conflict: { key: "note:0:11", ctl: "A.play" } });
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
    expect(feed(st, step("A.play"), [msg([0x90, 100, 127])])).toMatchObject({ conflict: { ctl: "shift" } });
  });

  it("pads with the same keys in every mode are handled by the app's pad mode", () => {
    let st = newState("x");
    for (let n = 1; n <= 4; n++) st = state(feed(st, step(`A.hc${n}`), [noteOn(0, 20 + n)]));
    st = state(feed(st, step("A.loop1"), [noteOn(0, 21)]));
    expect([1, 2, 3, 4].map((n) => st.map[`note:0:${20 + n}`]?.ctl)).toEqual(["A.pad1", "A.pad2", "A.pad3", "A.pad4"]);
    expect(st.results["A.sampler3"]).toEqual({ status: "done", note: "shared" });
    const i = STEPS.findIndex((s) => s.id === "A.loop1");
    expect(STEPS[seek(st, STEPS, i, 1)]?.pad?.deck).not.toBe("A"); // remaining pad steps of deck A are skipped
    expect(st.results["B.loop1"]).toBeUndefined();
  });

  it("the generic template covers every on-screen control once", () => {
    const g = genericSteps();
    expect(new Set(g.map((s) => s.id)).size).toBe(g.length);
    for (const id of ["A.play", "B.vol", "xfader", "lib.scroll", "A.jog"]) expect(g.some((s) => s.ctl === id)).toBe(true);
  });
});

describe("ACAPEL / INSTRU", () => {
  it("ACAPEL kills low and mid, INSTRU only mid, pressing again restores", () => {
    const eq = { lo: 3, mid: -2 };
    const a = toggleKill(null, "acapella", eq);
    expect(a).toMatchObject({ lo: -24, mid: -24 });
    expect(toggleKill(a.kill, "acapella", { lo: -24, mid: -24 })).toEqual({ kill: null, lo: 3, mid: -2 });
    const i = toggleKill(a.kill, "instru", { lo: -24, mid: -24 });
    expect(i).toMatchObject({ lo: 3, mid: -24 });
    expect(toggleKill(i.kill, "instru", { lo: 3, mid: -24 })).toEqual({ kill: null, lo: 3, mid: -2 });
  });
});
