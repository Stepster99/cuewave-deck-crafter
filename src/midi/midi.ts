/** Web MIDI: inputs/outputs, hot-plug, MIDI learn, SHIFT layer, mapping storage and LED feedback. */
import { decks } from "@/audio/decks";
import { actions, setCtl } from "@/controls/actions";
import type { DeckId } from "@/controls/defs";
import { modes } from "@/controls/modes";
import { askConfirm, log, useStore } from "@/store";
import { ledState } from "./leds";
import {
  absValue, assign, learnMode, ledMessage, lookup, parseMidi, relTicks, sanitizeProfile, SHIFT,
  type MapEntry, type MidiMsg, type Profile,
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
  if (count() && !(await askConfirm(`Vorlage „${p.name}“ laden und aktuelle Zuweisungen ersetzen?`, "Laden")))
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
  const v = absValue(id, val);
  if (v != null) setCtl(id, v);
}

export function handleMidi(data: ArrayLike<number>) {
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

  const mapped = lookup(p.map, key, shifted);
  log(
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

  if (!mapped) return;
  run(mapped, val);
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
    access = await navigator.requestMIDIAccess({ sysex: false });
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
