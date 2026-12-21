/** Guided controller setup: step model and detection rules. Pure functions, no browser APIs. */
import { ctlLabel, DECK_IDS, type DeckId } from "@/controls/defs";
import { SHIFT, type MapMode, type MidiMap, type MidiMsg, type Profile } from "./mapping";

/** button = press; hold = press and hold (touch); axis = fader/knob; encoder = jog/browse; shiftkey = SHIFT. */
export type StepKind = "button" | "hold" | "axis" | "encoder" | "shiftkey";
export interface PadRef {
  deck: DeckId;
  mode: "hotcue" | "loops" | "sampler" | "stems";
  n: number;
}
export interface Step {
  id: string;
  /** App target; null = recorded only, no function yet. */
  ctl: string | null;
  kind: StepKind;
  /** Large instruction. */
  text: string;
  /** Name printed on the controller. */
  element: string;
  /** What it does in the app. */
  fn: string;
  x: "left" | "center" | "right";
  y: "top" | "middle" | "bottom";
  /** Pressed while SHIFT is held. */
  shift?: boolean;
  /** Probably a pure hardware control that sends nothing. */
  hardware?: boolean;
  pad?: PadRef;
}

export interface StepResult {
  status: "done" | "skipped";
  /** Map key (including "shift+") or, for the SHIFT step, the key of the SHIFT button. */
  key?: string;
  mode?: MapMode;
  /** "shared" = same pads as HOT CUE, the app keeps the pad mode. */
  note?: "shared";
}

/** Everything that is saved between sessions. */
export interface WizardState {
  preset: string;
  index: number;
  results: Record<string, StepResult>;
  map: MidiMap;
  shift: string[];
  /** null = LED test not answered yet. */
  ledFeedback: boolean | null;
}

export const newState = (preset: string): WizardState => ({
  preset, index: 0, results: {}, map: {}, shift: [], ledFeedback: null,
});

// ---- detection -------------------------------------------------------------
export interface Buf {
  key: string;
  vals: number[];
}
export interface Hit {
  key: string;
  mode: MapMode;
}

/** A fader, knob or encoder is assigned only after this many values of the same CC. */
export const NEEDED = 3;

const twos = (v: number) => (v >= 1 && v <= 9) || (v >= 119 && v <= 127);
const centre = (v: number) => v !== 64 && v >= 58 && v <= 70;

/** Relative encoders send only small steps: around 1/127 or around 63/65. */
export function encoderMode(vals: number[]): MapMode {
  if (vals.every(twos)) return "relative";
  if (vals.every(centre)) return "relative64";
  return "abs";
}

/** Feeds one message into a step; `hit` is set once the element is recognised. */
export function detect(step: Step, buf: Buf | null, msg: MidiMsg): { buf: Buf | null; hit?: Hit } {
  if (step.kind === "button" || step.kind === "hold" || step.kind === "shiftkey") {
    if (msg.kind === "pb" || msg.val === 0) return { buf }; // note-off / release
    return { buf: null, hit: { key: msg.key, mode: "button" } };
  }
  if (msg.kind === "note") return { buf };
  const v = Math.round(msg.val);
  const next: Buf = { key: msg.key, vals: buf?.key === msg.key ? [...buf.vals, v] : [v] };
  if (next.vals.length < NEEDED) return { buf: next };
  if (step.kind === "encoder") {
    let mode: MapMode = msg.kind === "cc" ? encoderMode(next.vals) : "abs";
    if (mode === "abs" && step.ctl === "lib.scroll") mode = "relative";
    return { buf: null, hit: { key: msg.key, mode } };
  }
  if (new Set(next.vals).size < 2) return { buf: next }; // a fader has to move
  return { buf: null, hit: { key: msg.key, mode: "abs" } };
}

// ---- assignments -----------------------------------------------------------
const isPadCtl = (deck: DeckId, ctl: string) => new RegExp(`^${deck}\\.(hc|pad)\\d$`).test(ctl);
const sharedDeck = (map: MidiMap, deck: DeckId) =>
  Object.values(map).some((m) => new RegExp(`^${deck}\\.pad\\d$`).test(m.ctl));
const isPadMode = (step: Step) => !!step.ctl?.endsWith(".padMode");

const without = <T,>(rec: Record<string, T>, key: string) => {
  const next = { ...rec };
  delete next[key];
  return next;
};

/** Target a step really writes: hot-cue pads become app-managed pads once the modes share keys. */
function targetOf(st: WizardState, step: Step): string | null {
  const p = step.pad;
  if (p?.mode === "hotcue" && sharedDeck(st.map, p.deck)) return `${p.deck}.pad${p.n}`;
  return step.ctl;
}

/** Removes what a step assigned earlier (for "again", "back" and "skip"). */
export function clearStep(st: WizardState, step: Step): WizardState {
  const r = st.results[step.id];
  if (!r) return st;
  const next = { ...st, results: without(st.results, step.id) };
  if (!r.key) return next;
  if (step.kind === "shiftkey") return { ...next, shift: st.shift.filter((k) => k !== r.key) };
  const cur = st.map[r.key];
  if (cur && (cur.ctl === step.ctl || (step.pad && isPadCtl(step.pad.deck, cur.ctl))))
    next.map = without(st.map, r.key);
  return next;
}

export function skipStep(st: WizardState, step: Step): WizardState {
  const base = clearStep(st, step);
  return { ...base, results: { ...base.results, [step.id]: { status: "skipped" } } };
}

/** The pads send the same keys in every pad mode: the app keeps the mode (HOT CUE / LOOPS). */
function sharePads(st: WizardState, steps: Step[], deck: DeckId): WizardState {
  const map: MidiMap = {};
  for (const [k, m] of Object.entries(st.map)) {
    const hc = new RegExp(`^${deck}\\.hc(\\d)$`).exec(m.ctl);
    map[k] = hc && !k.startsWith(SHIFT) ? { ctl: `${deck}.pad${hc[1]}`, mode: m.mode } : m;
  }
  const results = { ...st.results };
  for (const s of steps)
    if (s.pad && s.pad.deck === deck && s.pad.mode !== "hotcue")
      results[s.id] = { status: "done", note: "shared" };
  return { ...st, map, results };
}

export interface Conflict {
  key: string;
  /** What the message is assigned to at the moment. */
  ctl: string;
}

/**
 * Assigns a recognised element. A message that already belongs to another element
 * returns a conflict; `force` overwrites it.
 */
export function applyHit(
  st: WizardState, steps: Step[], step: Step, hit: Hit, shiftHeld: boolean, force = false,
): { state: WizardState } | { conflict: Conflict } {
  const base = clearStep(st, step);
  const done = (s: WizardState, key: string): { state: WizardState } => ({
    state: { ...s, results: { ...s.results, [step.id]: { status: "done", key, mode: hit.mode } } },
  });

  if (step.kind === "shiftkey") {
    const other = base.map[hit.key];
    const clash = !!other && !other.ctl.endsWith(".padMode"); // MODE may be SHIFT and pad mode at once
    if (clash && !force) return { conflict: { key: hit.key, ctl: other.ctl } };
    const s = clash ? dropKey(base, hit.key) : base;
    return done({ ...s, shift: [...s.shift.filter((k) => k !== hit.key), hit.key] }, hit.key);
  }

  const key = step.shift && shiftHeld ? SHIFT + hit.key : hit.key;
  const cur = base.map[key];
  const p = step.pad;
  if (p && p.mode !== "hotcue" && cur && isPadCtl(p.deck, cur.ctl))
    return { state: sharePads(base, steps, p.deck) };

  const ctl = targetOf(base, step);
  if (!ctl) return done(base, key); // recorded only
  const isShift = key === hit.key && base.shift.includes(key) && !isPadMode(step);
  if (!force) {
    if (isShift) return { conflict: { key, ctl: "shift" } };
    if (cur && cur.ctl !== ctl) return { conflict: { key, ctl: cur.ctl } };
  }
  let s = cur && cur.ctl !== ctl ? dropKey(base, key) : base;
  if (isShift) s = dropShift(s, key);
  return done({ ...s, map: { ...s.map, [key]: { ctl, mode: hit.mode } } }, key);
}

/** Takes a key away from the step that owned it; that step is open again. */
function dropKey(st: WizardState, key: string): WizardState {
  const results: Record<string, StepResult> = {};
  for (const [id, r] of Object.entries(st.results))
    if (r.key !== key || st.shift.includes(key)) results[id] = r;
  return { ...st, map: without(st.map, key), results };
}
function dropShift(st: WizardState, key: string): WizardState {
  const results: Record<string, StepResult> = {};
  for (const [id, r] of Object.entries(st.results)) if (r.key !== key) results[id] = r;
  return { ...st, shift: st.shift.filter((k) => k !== key), results };
}

/** Next / previous step, jumping over pad steps the app took over ("shared"). */
export function seek(st: WizardState, steps: Step[], from: number, dir: 1 | -1): number {
  let i = from + dir;
  while (i >= 0 && i < steps.length && st.results[steps[i]?.id ?? ""]?.note === "shared") i += dir;
  return Math.max(0, Math.min(steps.length, i));
}

// ---- summary and export ----------------------------------------------------
export function keyText(key: string): string {
  const shift = key.startsWith(SHIFT);
  const [kind, ch, num] = (shift ? key.slice(SHIFT.length) : key).split(":");
  const body =
    kind === "pb" ? "Pitchbend" : `${kind === "note" ? "Note" : "CC"} ${num}`;
  return `${shift ? "SHIFT + " : ""}${body} · Kanal ${Number(ch) + 1}`;
}

const MODE_TEXT: Record<MapMode, string> = {
  button: "Taste", abs: "Regler", relative: "Encoder (1/127)", relative64: "Encoder (63/65)",
};

export interface Row {
  step: Step;
  status: "done" | "skipped" | "open";
  midi: string;
  fn: string;
}

export function summary(st: WizardState, steps: Step[]): Row[] {
  return steps.map((step) => {
    const r = st.results[step.id];
    if (!r) return { step, status: "open", midi: "–", fn: step.fn };
    if (r.status === "skipped") return { step, status: "skipped", midi: "übersprungen", fn: step.fn };
    if (r.note === "shared")
      return { step, status: "done", midi: "gleiche Tasten wie HOT CUE", fn: step.ctl ? "über Pad-Modus in der App" : step.fn };
    const now = r.key && step.kind !== "shiftkey" ? st.map[r.key]?.ctl : undefined;
    return {
      step,
      status: "done",
      midi: r.key ? `${keyText(r.key)}${r.mode ? ` · ${MODE_TEXT[r.mode]}` : ""}` : "–",
      fn: now && now !== step.ctl ? ctlLabel(now) : step.fn,
    };
  });
}

/** LED-capable assignments: buttons on a note or CC, without the SHIFT layer. */
export const ledKeys = (map: MidiMap) =>
  Object.entries(map)
    .filter(([k, m]) => m.mode === "button" && /^(note|cc):/.test(k))
    .map(([k]) => k);

export const profileOf = (st: WizardState): Profile => ({
  map: st.map, shift: st.shift, ledFeedback: st.ledFeedback !== false,
});

/** A finished preset file: drop it into src/midi/presets/ as it is. */
export const toPreset = (st: WizardState, name: string, controller: string, steps: Step[]) => ({
  name, controller, steps, ...profileOf(st),
});

// ---- step lists ------------------------------------------------------------
const KINDS: readonly string[] = ["button", "hold", "axis", "encoder", "shiftkey"];
const pick = <T extends string>(v: unknown, all: readonly T[], def: T): T =>
  all.includes(v as T) ? (v as T) : def;

/** Reads the `steps` of a preset file. */
export function sanitizeSteps(raw: unknown): Step[] {
  if (!Array.isArray(raw)) return [];
  const out: Step[] = [];
  for (const r of raw as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const { id, ctl, kind, text, pad } = o;
    if (typeof id !== "string" || typeof text !== "string" || !KINDS.includes(kind as string)) continue;
    const step: Step = {
      id,
      ctl: typeof ctl === "string" ? ctl : null,
      kind: kind as StepKind,
      text,
      element: typeof o["element"] === "string" ? o["element"] : id,
      fn: typeof o["fn"] === "string" ? o["fn"] : typeof ctl === "string" ? ctlLabel(ctl) : "noch ohne Funktion",
      x: pick(o["x"], ["left", "center", "right"] as const, "center"),
      y: pick(o["y"], ["top", "middle", "bottom"] as const, "middle"),
    };
    if (o["shift"] === true) step.shift = true;
    if (o["hardware"] === true) step.hardware = true;
    if (pad && typeof pad === "object") {
      const p = pad as Record<string, unknown>;
      const n = Number(p["n"]);
      if ((p["deck"] === "A" || p["deck"] === "B") && n >= 1 && n <= 4)
        step.pad = {
          deck: p["deck"],
          mode: pick(p["mode"], ["hotcue", "loops", "sampler", "stems"] as const, "hotcue"),
          n,
        };
    }
    out.push(step);
  }
  return out;
}

/** "Eigener Controller – alle Funktionen": every target of the app, in plain words. */
export function genericSteps(): Step[] {
  const steps: Step[] = [];
  const add = (ctl: string, kind: StepKind, verb: string, x: Step["x"], y: Step["y"]) =>
    steps.push({ id: ctl, ctl, kind, text: `${verb}: ${ctlLabel(ctl)}`, element: ctlLabel(ctl), fn: ctlLabel(ctl), x, y });
  for (const dk of DECK_IDS) {
    const x = dk === "A" ? "left" : "right";
    add(`${dk}.jog`, "encoder", "Drehe das Jogwheel", x, "top");
    add(`${dk}.jogTouch`, "hold", "Berühre das Jogwheel oben", x, "top");
    add(`${dk}.pitch`, "axis", "Schiebe den Pitch-Fader ganz hoch und runter", x, "middle");
    for (const k of ["play", "cue", "sync", "keylock", "pfl", "nudgeM", "nudgeP"])
      add(`${dk}.${k}`, "button", "Drücke die Taste", x, "bottom");
    for (const k of ["hc1", "hc2", "hc3", "hc4", "hcdel", "loop1", "loop4", "loop8", "loopoff"])
      add(`${dk}.${k}`, "button", "Drücke die Taste", x, "middle");
    add(`${dk}.vol`, "axis", "Bewege den Kanal-Fader ganz hoch und runter", "center", "middle");
    for (const k of ["gain", "hi", "mid", "lo", "filter", "echo"])
      add(`${dk}.${k}`, "axis", "Drehe den Regler ganz nach links und rechts", "center", "top");
    add(`${dk}.load`, "button", "Drücke die Taste", "center", "top");
  }
  add("xfader", "axis", "Schiebe den Crossfader ganz nach links und zurück", "center", "bottom");
  for (const k of ["master", "cuemix", "hpvol"])
    add(k, "axis", "Drehe den Regler ganz nach links und rechts", "center", "top");
  add("lib.scroll", "encoder", "Drehe den Browse-Regler", "center", "top");
  add("lib.up", "button", "Drücke die Taste", "center", "top");
  add("lib.down", "button", "Drücke die Taste", "center", "top");
  steps.push({
    id: "shift", ctl: null, kind: "shiftkey", text: "Drücke die SHIFT-Taste (falls vorhanden)",
    element: "SHIFT", fn: ctlLabel("shift"), x: "center", y: "middle",
  });
  return steps;
}
