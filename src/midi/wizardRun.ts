/** Setup assistant at runtime: receives MIDI, runs the timers and keeps the progress in localStorage. */
import { create } from "zustand";
import { useStore } from "@/store";
import type { MidiMsg, Profile } from "./mapping";
import { exitDemo, ledTest, midiHooks, setTestProfile, storeProfile } from "./midi";
import { PRESETS } from "./presets";
import { downloadJson } from "./storage";
import {
  applyHit,
  clearStep,
  detect,
  fallbackHit,
  genericSteps,
  isShiftMsg,
  keyText,
  ledKeys,
  newState,
  profileOf,
  progress,
  sameAsUnshifted,
  seek,
  skipStep,
  stateFromProfile,
  toPreset,
  type Buf,
  type Conflict,
  type Hit,
  type Step,
  type WizardState,
} from "./wizard";

export interface Template {
  id: string;
  name: string;
  controller: string;
  steps: Step[];
  /** The preset's finished setup, if it has one: basis for "only missing elements". */
  profile?: Profile;
}

const GENERIC: Template = {
  id: "eigener-controller",
  name: "Eigener Controller – alle Funktionen",
  controller: "Eigener Controller",
  steps: genericSteps(),
};
/** Presets that bring a step list, plus the generic one. */
export const TEMPLATES: Template[] = [
  ...PRESETS.filter((p) => p.steps.length).map(
    ({ id, name, controller, steps, map, shift, ledFeedback }): Template =>
      Object.keys(map).length
        ? { id, name, controller, steps, profile: { map, shift, ledFeedback } }
        : { id, name, controller, steps },
  ),
  GENERIC,
];
const template = (id: string) => TEMPLATES.find((t) => t.id === id) ?? GENERIC;

/** Start state for "only missing elements"; null when the template has no finished setup. */
export const missingState = (tpl: Template) =>
  tpl.profile ? stateFromProfile(tpl.id, tpl.steps, tpl.profile) : null;

export type Stage = "setup" | "steps" | "led" | "summary" | "test";

/** Pause after an assignment before the next step starts. */
export const ADVANCE_MS = 600;
/** Without any signal for this long the step offers to skip. */
export const QUIET_MS = 8000;
/** A fader that never delivers a clear winner: after this long the most frequent CC / pitch bend is taken. */
export const FALLBACK_MS = 2000;
/** SHIFT step, key already assigned without SHIFT: wait this long for a message of its own. */
export const SAME_MS = 3000;
/** Pause after an assignment that comes with an explanation to read. */
export const ADVANCE_HINT_MS = 2500;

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
  conflict: (Conflict & { hit: Hit; layer: boolean }) | null;
  /** SHIFT step: "wait" = an already assigned key arrived, "used" = stored on the app's SHIFT layer. */
  same: "wait" | "used" | null;
  /** Result of "Demo-Modus beenden"; null = not pressed yet. */
  demo: { outs: number; sysex: boolean } | null;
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
  open: false,
  stage: "setup",
  tpl: first,
  st: newState(first.id),
  resume: null,
  live: "",
  got: 0,
  flash: false,
  conflict: null,
  same: null,
  demo: null,
  quiet: false,
  ledRunning: false,
  ledDone: 0,
  ledOuts: null,
  saved: false,
  hit: null,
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
  const ok =
    s &&
    s.st &&
    typeof s.st.index === "number" &&
    s.st.results &&
    s.st.map &&
    Array.isArray(s.st.shift);
  return ok && Object.keys(s.st.results).length ? s : null;
}

// ---- timers and per-step state -----------------------------------------------
let buf: Buf | null = null;
let advanceT: ReturnType<typeof setTimeout> | undefined;
let quietT: ReturnType<typeof setTimeout> | undefined;
let fallbackT: ReturnType<typeof setTimeout> | undefined;
let sameT: ReturnType<typeof setTimeout> | undefined;
let sameKey = "";

function armQuiet() {
  clearTimeout(quietT);
  quietT = setTimeout(() => set({ quiet: true }), QUIET_MS);
}
function stopTimers() {
  clearTimeout(advanceT);
  clearTimeout(quietT);
  clearTimeout(fallbackT);
  clearTimeout(sameT);
  fallbackT = sameT = undefined;
}
/** Arriving at a step. */
function enter() {
  buf = null;
  stopTimers();
  set({ conflict: null, same: null, quiet: false, flash: false, live: "", got: 0 });
  if (get().stage === "steps") armQuiet();
}

const current = () => get().tpl.steps[get().st.index];

function goto(index: number) {
  const { tpl, st } = get();
  if (index >= tpl.steps.length) {
    set({
      st: { ...st, index: tpl.steps.length },
      stage: ledKeys(st.map).length && st.ledFeedback === null ? "led" : "summary",
    });
  } else set({ st: { ...st, index }, stage: "steps" });
  persist();
  enter();
}

/** `layer` = store on the app's SHIFT layer ("shift+"); a key the controller sends only with SHIFT is stored as it is. */
function commit(step: Step, hit: Hit, force: boolean, layer: boolean) {
  const { st, tpl } = get();
  const r = applyHit(st, tpl.steps, step, hit, layer, force);
  if ("conflict" in r) {
    set({ conflict: { ...r.conflict, hit, layer }, same: null });
    return;
  }
  stopTimers();
  set({ st: r.state, flash: true, conflict: null, quiet: false, same: layer ? "used" : null });
  persist();
  advanceT = setTimeout(
    () => goto(seek(get().st, get().tpl.steps, get().st.index, 1)),
    layer ? ADVANCE_HINT_MS : ADVANCE_MS,
  );
}

/** A recognised element: assign it — or, in a SHIFT step, first wait for a message the controller sends only with SHIFT. */
function offer(step: Step, hit: Hit) {
  clearTimeout(fallbackT);
  fallbackT = undefined;
  if (sameAsUnshifted(get().st, step, hit.key)) {
    if (sameT && sameKey === hit.key) return;
    clearTimeout(sameT);
    sameKey = hit.key;
    set({ same: "wait" });
    sameT = setTimeout(() => {
      sameT = undefined;
      commit(step, hit, false, true);
    }, SAME_MS);
    return;
  }
  commit(step, hit, false, false);
}

const liveText = (m: MidiMsg) => `${keyText(m.key)} · Wert ${Math.round(m.val)}`;

midiHooks.tap = (msg) => {
  const s = get();
  if (!s.open || s.stage === "test") return false;
  // Dialog open: buttons stay away from the decks; faders pass (e.g. the positions a controller reports).
  if (s.stage !== "steps") return msg.kind === "note";
  set({ live: liveText(msg) });
  const step = current();
  if (!step) return true;
  // A SHIFT button (press and release) is never a candidate for another element.
  if (isShiftMsg(s.st, step, msg)) return true;
  if (s.flash || s.conflict) return true;
  set({ quiet: false });
  armQuiet();
  const d = detect(step, buf, msg);
  buf = d.buf;
  set({ got: progress(buf) });
  if (d.hit) offer(step, d.hit);
  else if (buf && !fallbackT)
    fallbackT = setTimeout(() => {
      fallbackT = undefined;
      const hit = get().flash || get().conflict ? undefined : fallbackHit(step, buf);
      if (hit && current() === step) offer(step, hit);
    }, FALLBACK_MS);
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
  set({
    open: true,
    stage: "setup",
    resume: savedFor(tpl.id),
    saved: false,
    ledOuts: null,
    demo: null,
  });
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

/** Starts from step 1, continues where the last session stopped, or visits only what the preset leaves open. */
export function startWizard(how: "new" | "resume" | "missing") {
  const { tpl, resume: saved } = get();
  const missing = how === "missing" ? missingState(tpl) : null;
  if (missing) {
    set({ st: missing, saved: false, ledOuts: null });
    goto(seek(missing, tpl.steps, -1, 1));
    return;
  }
  if (how === "resume" && saved) {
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
  goto(
    stage === "steps"
      ? seek(st, tpl.steps, st.index, -1)
      : seek(st, tpl.steps, tpl.steps.length, -1),
  );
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
  if (overwrite) commit(step, c.hit, true, c.layer);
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

/** "Demo-Modus beenden": afterwards the LED test can be run and answered again. */
export function endDemo() {
  set({ demo: exitDemo(), ledOuts: null });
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
