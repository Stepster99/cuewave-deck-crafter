/** UI state. The audio engine lives outside React and pushes changes in here. */
import { create } from "zustand";
import { RANGES, type DeckId } from "@/controls/defs";
import type { Track } from "@/library/db";

export interface DeckMeta {
  title: string;
  bpm: number;
  duration: number;
}
export interface Device {
  id: string;
  label: string;
}
export type LibSort = "added" | "name" | "bpm";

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
  busy: number;
  search: string;
  sort: LibSort;
  sel: number;
  recording: boolean;
  outputs: Device[];
  outMaster: string;
  outHp: string;
  confirm: { text: string; action: string; resolve: (ok: boolean) => void } | null;
}

const emptyDeck: DeckMeta = { title: "", bpm: 0, duration: 0 };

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
  libReady: false,
  busy: 0,
  search: "",
  sort: "added",
  sel: 0,
  recording: false,
  outputs: [],
  outMaster: "",
  outHp: "off",
  confirm: null,
}));

export const log = (text: string) => useStore.setState({ log: text });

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
