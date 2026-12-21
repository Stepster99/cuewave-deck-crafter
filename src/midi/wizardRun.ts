/** Setup assistant at runtime: receives MIDI, runs the timers and keeps the progress in localStorage. */
import { create } from "zustand";
import { useStore } from "@/store";
import type { MidiMsg } from "./mapping";
import { ledTest, midiHooks, setTestProfile, storeProfile } from "./midi";
import { PRESETS } from "./presets";
import { downloadJson } from "./storage";
import {
  applyHit, clearStep, detect, genericSteps, keyText, ledKeys, newState, profileOf, seek, skipStep,
  toPreset, type Buf, type Conflict, type Hit, type Step, type WizardState,
} from "./wizard";

export interface Template {
  id: string;
  name: string;
  controller: string;
  steps: Step[];
}

const GENERIC: Template = {
  id: "eigener-controller",
  name: "Eigener Controller – alle Funktionen",
  controller: "Eigener Controller",
  steps: genericSteps(),
};
/** Presets that bring a step list, plus the generic one. */
export const TEMPLATES: Template[] = [
  ...PRESETS.filter((p) => p.steps.length).map(({ id, name, controller, steps }) => ({ id, name, controller, steps })),
  GENERIC,
];
const template = (id: string) => TEMPLATES.find((t) => t.id === id) ?? GENERIC;

export type Stage = "setup" | "steps" | "led" | "summary" | "test";

/** Pause after an assignment before the next step starts. */
export const ADVANCE_MS = 600;
/** Without any signal for this long the step offers to skip. */
export const QUIET_MS = 8000;

interface WizUi {
  open: boolean;
  stage: Stage;
  tpl: Template;
  st: WizardState;
  /** Saved progress of the chosen template, offered on the setup page. */
  resume: { st: WizardState; stage: Stage } | null;
  /** Last received message, in plain words. */
  live: string;
  /** Values collected for the current fader/encoder (of NEEDED). */
  got: number;
  /** Just assigned: short pause, then on to the next step. */
  flash: boolean;
  conflict: (Conflict & { hit: Hit }) | null;
  quiet: boolean;
  ledRunning: boolean;
  ledDone: number;
  /** MIDI outputs the LED test reached; null = not run yet. */
  ledOuts: number | null;
  saved: boolean;
  /** Test mode: last target triggered from the controller. */
  hit: { ctl: string; text: string; n: number } | null;
}

const first = TEMPLATES[0] ?? GENERIC;
export const useWizard = create<WizUi>(() => ({
  open: false, stage: "setup", tpl: first, st: newState(first.id), resume: null, live: "", got: 0,
  flash: false, conflict: null, quiet: false, ledRunning: false, ledDone: 0, ledOuts: null,
  saved: false, hit: null,
}));
const set = useWizard.setState;
const get = useWizard.getState;

// ---- progress in localStorage ------------------------------------------------
const KEY = "webdj-wizard";
type Saved = Record<string, { st: WizardState; stage: Stage }>;

function readSaved(): Saved {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Saved) : {};
  } catch {
    return {};
  }
}
function persist() {
  const { st, stage } = get();
  try {
    const all = readSaved();
    all[st.preset] = { st, stage: stage === "test" ? "summary" : stage };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked */
  }
}
function savedFor(id: string) {
  const s = readSaved()[id];
  const ok = s && s.st && typeof s.st.index === "number" && s.st.results && s.st.map && Array.isArray(s.st.shift);
  return ok && Object.keys(s.st.results).length ? s : null;
}

// ---- timers and per-step state -----------------------------------------------
let buf: Buf | null = null;
const held = new Set<string>();
let advanceT: ReturnType<typeof setTimeout> | undefined;
let quietT: ReturnType<typeof setTimeout> | undefined;

function armQuiet() {
  clearTimeout(quietT);
  quietT = setTimeout(() => set({ quiet: true }), QUIET_MS);
}
function stopTimers() {
  clearTimeout(advanceT);
  clearTimeout(quietT);
}
/** Arriving at a step. */
function enter() {
  buf = null;
  held.clear();
  stopTimers();
  set({ conflict: null, quiet: false, flash: false, live: "", got: 0 });
  if (get().stage === "steps") armQuiet();
}

const current = () => get().tpl.steps[get().st.index];

function goto(index: number) {
  const { tpl, st } = get();
  if (index >= tpl.steps.length) {
    set({ st: { ...st, index: tpl.steps.length }, stage: ledKeys(st.map).length && st.ledFeedback === null ? "led" : "summary" });
  } else set({ st: { ...st, index }, stage: "steps" });
  persist();
  enter();
}

function commit(step: Step, hit: Hit, force: boolean) {
  const { st, tpl } = get();
  const r = applyHit(st, tpl.steps, step, hit, held.size > 0, force);
  if ("conflict" in r) {
    set({ conflict: { ...r.conflict, hit } });
    return;
  }
  clearTimeout(quietT);
  set({ st: r.state, flash: true, conflict: null, quiet: false });
  persist();
  advanceT = setTimeout(() => goto(seek(get().st, get().tpl.steps, get().st.index, 1)), ADVANCE_MS);
}

const liveText = (m: MidiMsg) => `${keyText(m.key)} · Wert ${Math.round(m.val)}`;

midiHooks.tap = (msg) => {
  const s = get();
  if (!s.open || s.stage === "test") return false;
  if (s.stage !== "steps") return true; // dialog open: keep the decks quiet
  set({ live: liveText(msg) });
  if (s.flash || s.conflict) return true;
  const step = current();
  if (!step) return true;
  set({ quiet: false });
  armQuiet();
  // A SHIFT button is only "held" here, unless the step is about that very button.
  const own = step.kind === "shiftkey" || !!step.ctl?.endsWith(".padMode");
  if (!own && msg.kind !== "pb" && s.st.shift.includes(msg.key)) {
    if (msg.val > 0) held.add(msg.key);
    else held.delete(msg.key);
    return true;
  }
  const d = detect(step, buf, msg);
  buf = d.buf;
  set({ got: buf?.vals.length ?? 0 });
  if (d.hit) commit(step, d.hit, false);
  return true;
};

midiHooks.hit = (msg, ctl) => {
  if (get().stage !== "test") return;
  set({ hit: { ctl, text: liveText(msg), n: (get().hit?.n ?? 0) + 1 } });
};

// ---- commands ------------------------------------------------------------------
export function openWizard() {
  if (useStore.getState().learn) useStore.setState({ learn: false, learnTarget: null });
  const { tpl } = get();
  set({ open: true, stage: "setup", resume: savedFor(tpl.id), saved: false, ledOuts: null });
}

export function closeWizard() {
  stopTimers();
  if (get().stage === "test") setTestProfile(null);
  if (get().stage !== "setup") persist();
  set({ open: false, stage: "setup", hit: null });
}

export function chooseTemplate(id: string) {
  const tpl = template(id);
  set({ tpl, resume: savedFor(tpl.id) });
}

/** Starts from step 1, or continues where the last session stopped. */
export function startWizard(resume: boolean) {
  const { tpl, resume: saved } = get();
  if (resume && saved) {
    const stage: Stage = saved.stage === "led" || saved.stage === "summary" ? saved.stage : "steps";
    set({ st: saved.st, stage, saved: false, ledOuts: null });
    if (stage === "steps") goto(Math.min(saved.st.index, tpl.steps.length - 1));
    else enter();
    return;
  }
  set({ st: newState(tpl.id), saved: false, ledOuts: null });
  goto(0);
}

export function skip() {
  const step = current();
  if (!step) return;
  set({ st: skipStep(get().st, step) });
  goto(seek(get().st, get().tpl.steps, get().st.index, 1));
}

export function back() {
  const { st, tpl, stage } = get();
  goto(stage === "steps" ? seek(st, tpl.steps, st.index, -1) : seek(st, tpl.steps, tpl.steps.length, -1));
}

/** Clears the current step's assignment and listens again. */
export function retry() {
  const step = current();
  if (!step) return;
  set({ st: clearStep(get().st, step) });
  persist();
  enter();
}

export function resolveConflict(overwrite: boolean) {
  const c = get().conflict;
  const step = current();
  if (!c || !step) return;
  set({ conflict: null });
  buf = null;
  if (overwrite) commit(step, c.hit, true);
  else armQuiet();
}

/** Jump to one step from the summary. */
export const redo = (index: number) => goto(index);
export const toSummary = () => goto(get().tpl.steps.length);

export async function runLedTest() {
  const keys = ledKeys(get().st.map);
  set({ ledRunning: true, ledDone: 0 });
  const outs = await ledTest(keys, (n) => set({ ledDone: n }));
  set({ ledRunning: false, ledOuts: outs });
}

/** Answer to "Haben die Tasten geleuchtet?" — "no" switches LED feedback off for this controller. */
export function answerLed(lit: boolean) {
  set({ st: { ...get().st, ledFeedback: lit }, stage: "summary" });
  persist();
}

/** Run the LED test again from the summary. */
export const toLed = () => set({ stage: "led", ledOuts: null });

export function saveWizard() {
  const { st, tpl } = get();
  storeProfile(profileOf(st), tpl.controller);
  set({ saved: true });
}

export function exportWizard() {
  const { st, tpl } = get();
  downloadJson(`${tpl.id}.json`, toPreset(st, tpl.controller, tpl.controller, tpl.steps));
}

/** Test mode: the unsaved setup drives the app; every movement is shown on screen. */
export function startTest() {
  setTestProfile(profileOf(get().st));
  set({ stage: "test", hit: null });
}
export function stopTest() {
  setTestProfile(null);
  set({ stage: "summary", hit: null });
}
