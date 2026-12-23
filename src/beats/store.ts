/** What the sampler and beats show on screen. */
import { create } from "zustand";
import type { Layer } from "./styles";

export type PadKind = "layer" | "fx" | "own";
export interface OwnSample {
  name: string;
  loop: boolean;
  /** Tempo of a loop, 0 for one-shots. */
  bpm: number;
}
export interface BeatsState {
  /** Style id or "auto" = chosen by the song's tempo. */
  style: string;
  /** The style playing right now. */
  current: string;
  layers: Record<Layer, boolean>;
  /** Own samples on pads 13–16. */
  own: (OwnSample | null)[];
  ownOn: boolean[];
  /** Step 0…15 that is sounding, −1 when silent. */
  step: number;
  /** Tempo the beats run at and where it comes from ("A", "B" or "" = own clock). */
  bpm: number;
  source: string;
  /** Beat detection for the running song: working, clear or not clear enough. */
  lock: "none" | "working" | "ok" | "weak";
  /** Pads that were just triggered (light up briefly). */
  flash: Record<number, number>;
}
export const noLayers = (): Record<Layer, boolean> => ({
  kick: false,
  clap: false,
  hats: false,
  perc: false,
  bass: false,
});
export const useBeats = create<BeatsState>(() => ({
  style: (typeof localStorage !== "undefined" && localStorage.getItem("webdj-style")) || "auto",
  current: "house",
  layers: noLayers(),
  own: [null, null, null, null],
  ownOn: [false, false, false, false],
  step: -1,
  bpm: 124,
  source: "",
  lock: "none",
  flash: {},
}));
