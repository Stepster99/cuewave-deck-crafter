/** Web MIDI: inputs/outputs, hot-plug, MIDI learn, mapping storage and LED feedback. */
import { decks } from "@/audio/decks";
import { actions, setCtl } from "@/controls/actions";
import type { DeckId } from "@/controls/defs";
import { askConfirm, log, useStore } from "@/store";
import { ledState } from "./leds";
import {
  absValue, assign, learnMode, ledMessage, parseMidi, relDelta, sanitizeMap, type MidiMap,
} from "./mapping";
import { PRESETS } from "./presets";
import { downloadJson, loadMap, saveMap } from "./storage";

let access: MIDIAccess | null = null;
let map: MidiMap = loadMap();
/** Last LED value sent per mapping key — only changes go out. */
let ledCache: Record<string, boolean> = {};

const count = () => Object.keys(map).length;
useStore.setState({ mapCount: count() });

function setMap(next: MidiMap) {
  map = next;
  saveMap(map);
  ledCache = {};
  useStore.setState({ mapCount: count() });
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
export const exportMap = () => downloadJson("webdj-mapping.json", map);

export async function importMap(file: File) {
  try {
    const raw: unknown = JSON.parse(await file.text());
    // Accept both a bare mapping and a preset file ({ name, map }).
    const inner = raw && typeof raw === "object" && "map" in raw ? (raw as { map: unknown }).map : raw;
    const next = sanitizeMap(inner);
    if (!Object.keys(next).length) throw new Error("empty");
    setMap(next);
    log(`Mapping importiert (${count()} Zuweisungen)`);
  } catch {
    log("Ungültige Datei");
  }
}

export async function clearMap() {
  if (!(await askConfirm("Alle MIDI-Zuweisungen löschen?", "Löschen"))) return;
  setMap({});
  log("Mapping gelöscht");
}

export async function applyPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (count() && !(await askConfirm(`Vorlage „${p.name}“ laden und aktuelle Zuweisungen ersetzen?`, "Laden")))
    return;
  setMap({ ...p.map });
  log(`Vorlage geladen: ${p.name} (${count()} Zuweisungen)`);
}

// ---- input -----------------------------------------------------------------
export function handleMidi(data: ArrayLike<number>) {
  const msg = parseMidi(data);
  if (!msg) return;
  const { kind, ch, num, val, key } = msg;
  const mapped = map[key];
  log(`MIDI ${kind.toUpperCase()} ch${ch + 1} #${num} = ${Math.round(val)}${mapped ? " → " + mapped.ctl : ""}`);

  const { learn, learnTarget } = useStore.getState();
  if (learn && learnTarget) {
    if (kind === "note" && val === 0) return; // ignore note-off while learning
    const mode = learnMode(learnTarget, kind, val);
    setMap(assign(map, key, learnTarget, mode));
    useStore.setState({ learnTarget: null });
    log(`Zugewiesen: ${key} → ${learnTarget} (${mode})`);
    return;
  }

  if (!mapped) return;
  const id = mapped.ctl;
  const a = actions[id];
  if (!a) return;
  if (mapped.mode === "button") {
    a(val > 0 ? 1 : 0);
    return;
  }
  if (mapped.mode === "relative") {
    const delta = relDelta(val);
    if (id === "lib.scroll") a(Math.sign(delta));
    else {
      const d = decks[id[0] as DeckId];
      d.jogDelta += delta;
    }
    return;
  }
  const v = absValue(id, val);
  if (v != null) setCtl(id, v);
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

/** Runs every frame: on-screen buttons and controller LEDs show the same state. */
export function updateLeds() {
  const s = ledState();
  const cur = useStore.getState().leds;
  let changed = false;
  for (const k in s) if (cur[k] !== s[k]) changed = true;
  if (changed) useStore.setState({ leds: s });

  if (!access || !access.outputs.size) return;
  let outs: MIDIOutput[] | null = null;
  for (const [key, m] of Object.entries(map)) {
    if (m.mode !== "button" || !(m.ctl in s)) continue;
    const on = !!s[m.ctl];
    if (ledCache[key] === on) continue;
    ledCache[key] = on;
    const msg = ledMessage(key, on);
    if (!msg) continue;
    outs ??= midiOuts();
    for (const o of outs) {
      try {
        o.send(msg);
      } catch {
        /* port closed */
      }
    }
  }
}
