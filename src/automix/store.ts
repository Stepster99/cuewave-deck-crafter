/** Settings and live state of the auto mix. */
import { create } from "zustand";
import type { Energy, Length } from "./plan";

export interface AutoState {
  /** Library ids of the chosen songs, in playing order. */
  songs: number[];
  length: Length;
  energy: Energy;
  /** App sorts the songs by tempo and key. */
  sort: boolean;
  record: boolean;
  running: boolean;
  /** Index of the song that leads. */
  index: number;
  /** What is happening right now, in plain words. */
  status: string;
  /** Seconds until the next transition starts, null when unknown. */
  next: number | null;
  mixing: boolean;
}
const KEY = "webdj-automix";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<AutoState>;
  } catch {
    return {};
  }
})();
export const useAuto = create<AutoState>(() => ({
  songs: [],
  length: saved.length ?? "short",
  energy: saved.energy ?? "party",
  sort: saved.sort ?? true,
  record: saved.record ?? true,
  running: false,
  index: 0,
  status: "",
  next: null,
  mixing: false,
}));
export function setOption(o: Partial<Pick<AutoState, "length" | "energy" | "sort" | "record">>) {
  useAuto.setState(o);
  const { length, energy, sort, record } = useAuto.getState();
  localStorage.setItem(KEY, JSON.stringify({ length, energy, sort, record }));
}
/** Adds a song to the mix list or takes it out; the song that is playing stays. */
export const MAX_SONGS = 30;
export const toggleSong = (id: number) =>
  useAuto.setState((s) => {
    const i = s.songs.indexOf(id);
    if (i < 0) return s.songs.length < MAX_SONGS ? { songs: [...s.songs, id] } : {};
    if (s.running && i <= s.index + 1) return {}; // already played, playing or loaded
    return { songs: s.songs.filter((x) => x !== id) };
  });
