/** Web MIDI: inputs/outputs, hot-plug, MIDI learn, SHIFT layer, mapping storage and LED feedback. */
import { decks } from "@/audio/decks";
import { actions, setCtl } from "@/controls/actions";
import type { DeckId } from "@/controls/defs";
import { modes } from "@/controls/modes";
import { askConfirm, log, logSoon, useStore } from "@/store";
import { ledState } from "./leds";
import {
  absValue,
  assign,
  learnMode,
  ledMessage,
  lookup,
  msbKeyOf,
  parseMidi,
  relTicks,
  sanitizeProfile,
  SHIFT,
  value14,
  type MapEntry,
  type MidiMsg,
  type Profile,
} from "./mapping";
import { PRESETS } from "./presets";
import { downloadJson, loadProfile, saveProfile } from "./storage";

let access: MIDIAccess | null = null;
let profile: Profile = loadProfile();
/** Unsaved setup the assistant's test mode runs with. */
let testProfile: Profile | null = null;
/** Last LED value sent per mapping key — only changes go out. */
let ledCache: Record<string, boolean> = {};
/** SHIFT buttons held right now, and whether something was pressed together with them. */
const held = new Set<string>();
let shiftUsed = false;
/** Halves of 14-bit CC pairs received so far, per MSB key. */
const parts14: Record<string, [number, number]> = {};

/**
 * Hooks for the setup assistant: `tap` sees every message first and returns true to keep it
 * away from the decks; `hit` reports which target a message triggered (test mode).
 */
export const midiHooks: {
  tap: ((m: MidiMsg) => boolean) | null;
  hit: ((m: MidiMsg, ctl: string) => void) | null;
} = { tap: null, hit: null };

const active = () => testProfile ?? profile;
const count = () => Object.keys(profile.map).length;
useStore.setState({ mapCount: count() });

function setProfile(next: Profile) {
  profile = next;
  saveProfile(profile);
  ledCache = {};
  held.clear();
  useStore.setState({ mapCount: count() });
}

/** Makes a setup from the assistant the active mapping. */
export function storeProfile(p: Profile, name: string) {
  setProfile({ map: { ...p.map }, shift: [...p.shift], ledFeedback: p.ledFeedback });
  log(`Belegung gespeichert: ${name} (${count()} Zuweisungen)`);
}

export function setTestProfile(p: Profile | null) {
  testProfile = p;
  ledCache = {};
  held.clear();
}

// ---- learn ---------------------------------------------------------------
export function selectLearn(id: string) {
  useStore.setState({ learnTarget: id });
  log(`LEARN: jetzt Bedienelement am Controller für „${id}“ bewegen/drücken`);
}

export function toggleLearn() {
  const learn = !useStore.getState().learn;
  useStore.setState({ learn, learnTarget: null });
  if (learn) log("LEARN aktiv: Element anklicken, dann Controller bewegen.");
  else {
    ledCache = {};
    log(`LEARN beendet. ${count()} Zuweisungen.`);
  }
}

// ---- mapping files ---------------------------------------------------------
export const exportMap = () => downloadJson("webdj-mapping.json", profile);

export async function importMap(file: File) {
  try {
    // Accepts a bare mapping as well as a preset or an export of the assistant.
    const next = sanitizeProfile(JSON.parse(await file.text()));
    if (!Object.keys(next.map).length) throw new Error("empty");
    setProfile(next);
    log(`Mapping importiert (${count()} Zuweisungen)`);
  } catch {
    log("Ungültige Datei");
  }
}

export async function clearMap() {
  if (!(await askConfirm("Alle MIDI-Zuweisungen löschen?", "Löschen"))) return;
  setProfile({ map: {}, shift: [], ledFeedback: true });
  log("Mapping gelöscht");
}

export async function applyPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (
    count() &&
    !(await askConfirm(`Vorlage „${p.name}“ laden und aktuelle Zuweisungen ersetzen?`, "Laden"))
  )
    return;
  setProfile({ map: { ...p.map }, shift: [...p.shift], ledFeedback: p.ledFeedback });
  log(`Vorlage geladen: ${p.name} (${count()} Zuweisungen)`);
}

// ---- input -----------------------------------------------------------------
function run(entry: MapEntry, val: number) {
  let id = entry.ctl;
  const a = actions[id];
  if (!a) return;
  if (entry.mode === "button") {
    a(val > 0 ? 1 : 0);
    return;
  }
  if (entry.mode === "relative" || entry.mode === "relative64") {
    const delta = relTicks(entry.mode, val);
    if (id === "lib.scroll") a(Math.sign(delta));
    else {
      const d = decks[id[0] as DeckId];
      d.jogDelta += delta;
    }
    return;
  }
  // FILTER/LOW: the controller's filter knob drives EQ low instead of the filter.
  if (modes.filterLow && id.endsWith(".filter")) id = id.replace(".filter", ".lo");
  const v = absValue(id, entry.invert ? 127 - val : val);
  if (v != null) setCtl(id, v);
}

export function handleMidi(data: ArrayLike<number>) {
  if (data[0] === 0xf0) {
    // SysEx (e.g. the controller's answer to the identity request): shown only, never mapped.
    const hex = Array.from({ length: Math.min(data.length, 16) }, (_, i) =>
      (data[i] ?? 0).toString(16).padStart(2, "0"),
    );
    log(
      `MIDI SysEx empfangen (${data.length} Bytes): ${hex.join(" ")}${data.length > 16 ? " …" : ""}`,
    );
    return;
  }
  const msg = parseMidi(data);
  if (!msg) return;
  if (midiHooks.tap?.(msg)) return;
  const { kind, ch, num, val, key } = msg;
  const p = active();
  const { learn, learnTarget } = useStore.getState();
  const learning = learn && !!learnTarget;

  // SHIFT button: held = SHIFT layer; a short press alone triggers its own assignment (e.g. pad mode).
  if (!learning && kind !== "pb" && p.shift.includes(key)) {
    if (val > 0) {
      held.add(key);
      shiftUsed = false;
      log(`MIDI ${kind.toUpperCase()} ch${ch + 1} #${num} → SHIFT`);
      return;
    }
    held.delete(key);
    const own = p.map[key];
    if (!shiftUsed && own?.mode === "button") {
      actions[own.ctl]?.(1);
      actions[own.ctl]?.(0);
      midiHooks.hit?.(msg, own.ctl);
    }
    return;
  }
  const shifted = held.size > 0;
  if (shifted) shiftUsed = true;

  let mapped = lookup(p.map, key, shifted);
  let value: number | null = val;
  // 14-bit CC pair: both halves drive the element stored under the MSB key.
  const msb = mapped ? undefined : msbKeyOf(msg);
  const pair = msb ? lookup(p.map, msb, shifted) : mapped;
  if (pair?.mode === "abs14") {
    mapped = pair;
    value = value14(parts14, msb ?? key, msb ? "lsb" : "msb", val);
  }
  logSoon(
    `MIDI ${shifted ? "SHIFT+" : ""}${kind.toUpperCase()} ch${ch + 1} #${num} = ${Math.round(val)}${mapped ? " → " + mapped.ctl : ""}`,
  );

  if (learn && learnTarget) {
    if (kind === "note" && val === 0) return; // ignore note-off while learning
    useStore.setState({ learnTarget: null });
    if (learnTarget === "shift") {
      if (kind === "pb") return;
      setProfile({ ...profile, shift: [...profile.shift.filter((k) => k !== key), key] });
      log(`Zugewiesen: ${key} → SHIFT`);
      return;
    }
    const mode = learnMode(learnTarget, kind, val);
    const k = shifted ? SHIFT + key : key;
    setProfile({ ...profile, map: assign(profile.map, k, learnTarget, mode) });
    log(`Zugewiesen: ${k} → ${learnTarget} (${mode})`);
    return;
  }

  if (!mapped || value == null) return;
  run(mapped, value);
  midiHooks.hit?.(msg, mapped.ctl);
}

function bind() {
  if (!access) return;
  const sel = useStore.getState().midiIn;
  access.inputs.forEach((i) => {
    i.onmidimessage = sel === "*" || sel === i.id ? (e) => e.data && handleMidi(e.data) : null;
  });
}

function refreshPorts() {
  if (!access) return;
  const midiInputs: { id: string; label: string }[] = [];
  access.inputs.forEach((i) => midiInputs.push({ id: i.id, label: i.name ?? i.id }));
  const cur = useStore.getState().midiIn;
  useStore.setState({ midiInputs, midiIn: midiInputs.some((i) => i.id === cur) ? cur : "*" });
  bind();
  ledCache = {};
  log(`MIDI: ${access.inputs.size} Eingang/Eingänge, ${access.outputs.size} Ausgang/Ausgänge`);
  greetNumark();
}

export function setMidiInput(id: string) {
  useStore.setState({ midiIn: id });
  bind();
  ledCache = {};
}

export async function initMidi() {
  if (!("requestMIDIAccess" in navigator)) {
    log("Web-MIDI nicht verfügbar – bitte Chrome oder Edge verwenden.");
    return;
  }
  try {
    // SysEx is needed to end the demo mode of Numark controllers; without it everything else still works.
    access = await navigator
      .requestMIDIAccess({ sysex: true })
      .catch(() => navigator.requestMIDIAccess({ sysex: false }));
  } catch {
    log("MIDI-Zugriff verweigert");
    return;
  }
  access.onstatechange = refreshPorts; // hot-plug
  refreshPorts();
}

// ---- LED feedback ------------------------------------------------------------
/** Outputs that belong to the chosen input (same device name), otherwise all. */
function midiOuts(): MIDIOutput[] {
  if (!access) return [];
  const outs = [...access.outputs.values()];
  const sel = useStore.getState().midiIn;
  if (sel === "*") return outs;
  const inp = access.inputs.get(sel);
  const name = inp?.name;
  if (!name) return outs;
  const first = name.split(" ")[0] ?? name;
  return outs.filter((o) => o.name === name || !!o.name?.includes(first));
}

function send(outs: MIDIOutput[], msg: number[]) {
  for (const o of outs) {
    try {
      o.send(msg);
    } catch {
      /* port closed */
    }
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- demo mode (Numark) --------------------------------------------------------
/** Identity request: Numark controllers leave their demo light show when they get it. */
const EXIT_DEMO = [0xf0, 0x7e, 0x00, 0x06, 0x01, 0xf7];
/** Status request: the controller answers with the current fader and knob positions. */
const STATUS_REQUEST = [0xf0, 0x00, 0x20, 0x7f, 0x03, 0x01, 0xf7];
/** Outputs that already got the two requests since they were plugged in. */
const greeted = new Set<string>();

function wake(outs: MIDIOutput[]) {
  send(outs, EXIT_DEMO);
  setTimeout(() => {
    send(outs, STATUS_REQUEST);
    ledCache = {}; // light the LEDs again once the demo is over
  }, 100);
}

/** On plugging in: outputs named "Mixtrack" or "Numark" get the requests once. */
function greetNumark() {
  if (!access?.sysexEnabled) return;
  const outs = [...access.outputs.values()].filter((o) => o.state !== "disconnected");
  for (const id of greeted) if (!outs.some((o) => o.id === id)) greeted.delete(id);
  const fresh = outs.filter((o) => /mixtrack|numark/i.test(o.name ?? "") && !greeted.has(o.id));
  if (!fresh.length) return;
  for (const o of fresh) greeted.add(o.id);
  wake(fresh);
  log("Numark-Controller erkannt: Demo-Modus beenden, Reglerstellungen abfragen");
}

/** Button "Demo-Modus beenden": sends the requests to the controller's outputs, whatever their name. */
export function exitDemo(): { outs: number; sysex: boolean } {
  const outs = midiOuts();
  const sysex = !!access?.sysexEnabled;
  if (sysex && outs.length) wake(outs);
  log(
    sysex
      ? `Demo-Modus beenden: an ${outs.length} MIDI-Ausgang/Ausgänge gesendet`
      : "Demo-Modus beenden: SysEx ist nicht erlaubt",
  );
  return { outs: outs.length, sysex };
}

/** Lights the LED of each given button one after the other; `onStep` reports progress. */
export async function ledTest(keys: string[], onStep?: (done: number) => void, ms = 220) {
  const outs = midiOuts();
  let n = 0;
  for (const key of keys) {
    const on = ledMessage(key, true);
    const off = ledMessage(key, false);
    if (on && off) {
      send(outs, on);
      await wait(ms);
      send(outs, off);
      await wait(60);
    }
    onStep?.(++n);
  }
  ledCache = {};
  return outs.length;
}

/** Runs every frame: on-screen buttons and controller LEDs show the same state. */
export function updateLeds() {
  const s = ledState();
  const cur = useStore.getState().leds;
  let changed = false;
  for (const k in s) if (cur[k] !== s[k]) changed = true;
  if (changed) useStore.setState({ leds: s });

  const p = active();
  if (!p.ledFeedback || !access || !access.outputs.size) return;
  let outs: MIDIOutput[] | null = null;
  for (const [key, m] of Object.entries(p.map)) {
    if (m.mode !== "button" || !(m.ctl in s)) continue;
    const on = !!s[m.ctl];
    if (ledCache[key] === on) continue;
    ledCache[key] = on;
    const msg = ledMessage(key, on); // null for the SHIFT layer: one LED, one state
    if (!msg) continue;
    outs ??= midiOuts();
    send(outs, msg);
  }
}
