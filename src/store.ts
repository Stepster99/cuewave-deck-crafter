/** UI state. The audio engine lives outside React and pushes changes in here. */
import { create } from "zustand";
import { PITCH_RANGES, RANGES, setPitchLimits, type DeckId } from "@/controls/defs";
import type { Track } from "@/library/db";

export interface DeckMeta {
  title: string;
  bpm: number;
  key: string;
  duration: number;
}
export interface Device {
  id: string;
  label: string;
}
export type LibSort = "added" | "name" | "bpm" | "key";

export interface UiState {
  ctl: Record<string, number>;
  leds: Record<string, boolean>;
  deckMeta: Record<DeckId, DeckMeta>;
  log: string;
  learn: boolean;
  learnTarget: string | null;
  mapCount: number;
  midiInputs: Device[];
  midiIn: string;
  tracks: Track[];
  libReady: boolean;
  /** Background BPM analysis: tracks left; resting while music plays. */
  scan: { left: number; resting: boolean } | null;
  search: string;
  sort: LibSort;
  sel: number;
  /** Library folder shown on the right (null = all tracks). */
  folder: string | null;
  /** Folders opened in the folder tree. */
  openFolders: string[];
  /** Running import: done / total files. */
  importing: { done: number; total: number } | null;
  recording: boolean;
  recFormat: "wav" | "mp3";
  xfCurve: "soft" | "normal" | "cut";
  echoOut: boolean;
  quantize: boolean;
  /** All tracks equally loud. */
  level: boolean;
  /** Pitch fader range in ± %. */
  pitchRange: number;
  /** Library shows only tracks that fit the running deck (key and tempo). */
  match: boolean;
  /** Start time of the running recording (ms), null when not recording. */
  recStart: number | null;
  /** File of the last finished recording (desktop app only). */
  lastRecording: string | null;
  /** Last sound failure the app repaired by itself (shown in the audio menu). */
  soundIssue: string;
  outputs: Device[];
  outMaster: string;
  outHp: string;
  confirm: { text: string; action: string; resolve: (ok: boolean) => void } | null;
}

const emptyDeck: DeckMeta = { title: "", bpm: 0, key: "", duration: 0 };

const pitchRange = (() => {
  const v =
    typeof localStorage !== "undefined" ? Number(localStorage.getItem("webdj-pitch-range")) : 8;
  return PITCH_RANGES.find((r) => r === v) ?? 8;
})();
setPitchLimits(pitchRange);

export const useStore = create<UiState>(() => ({
  ctl: Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.def])),
  leds: {},
  deckMeta: { A: emptyDeck, B: emptyDeck },
  log: "MIDI: nicht verbunden",
  learn: false,
  learnTarget: null,
  mapCount: 0,
  midiInputs: [],
  midiIn: "*",
  tracks: [],
  folder: null,
  openFolders: [],
  importing: null,
  libReady: false,
  scan: null,
  search: "",
  sort: "added",
  sel: 0,
  recording: false,
  echoOut: false,
  pitchRange,
  match: false,
  quantize: typeof localStorage === "undefined" || localStorage.getItem("webdj-quantize") !== "off",
  level: typeof localStorage === "undefined" || localStorage.getItem("webdj-level") !== "off",
  xfCurve: ((): "soft" | "normal" | "cut" => {
    const c = typeof localStorage !== "undefined" ? localStorage.getItem("webdj-xfcurve") : null;
    return c === "normal" || c === "cut" ? c : "soft";
  })(),
  recFormat:
    typeof localStorage !== "undefined" && localStorage.getItem("webdj-rec-format") === "mp3"
      ? "mp3"
      : "wav",
  recStart: null,
  lastRecording: null,
  soundIssue: "",
  outputs: [],
  outMaster: "",
  outHp: "off",
  confirm: null,
}));

export const log = (text: string) => {
  pendingLog = null;
  useStore.setState({ log: text });
};

/** For streams of messages (jog, faders): shows the latest line at most 10× a second. */
let pendingLog: string | null = null;
let logTimer: ReturnType<typeof setTimeout> | undefined;
export const logSoon = (text: string) => {
  const idle = pendingLog === null && logTimer === undefined;
  pendingLog = text;
  if (idle) {
    useStore.setState({ log: text });
    pendingLog = null;
  }
  logTimer ??= setTimeout(() => {
    logTimer = undefined;
    if (pendingLog !== null) log(pendingLog);
  }, 100);
};

/** In-app replacement for window.confirm. */
export const askConfirm = (text: string, action = "OK") =>
  new Promise<boolean>((resolve) => {
    useStore.getState().confirm?.resolve(false);
    useStore.setState({
      confirm: {
        text,
        action,
        resolve: (ok) => {
          useStore.setState({ confirm: null });
          resolve(ok);
        },
      },
    });
  });
