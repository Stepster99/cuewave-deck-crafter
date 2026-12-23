/** Control IDs, ranges and value curves shared by screen controls, MIDI and keyboard. */
import { clamp } from "@/audio/math";

export type DeckId = "A" | "B";
export const DECK_IDS: readonly DeckId[] = ["A", "B"];
export const otherDeck = (d: DeckId): DeckId => (d === "A" ? "B" : "A");

export interface Range {
  min: number;
  max: number;
  def: number;
}

const DECK_AXES: Record<string, Range> = {
  vol: { min: 0, max: 1, def: 0.9 },
  gain: { min: 0, max: 2, def: 1 },
  hi: { min: -24, max: 6, def: 0 },
  mid: { min: -24, max: 6, def: 0 },
  lo: { min: -24, max: 6, def: 0 },
  filter: { min: -1, max: 1, def: 0 },
  echo: { min: 0, max: 1, def: 0 },
  pitch: { min: -8, max: 8, def: 0 },
  jog: { min: -1, max: 1, def: 0 },
};

export const RANGES: Record<string, Range> = {
  xfader: { min: 0, max: 1, def: 0.5 },
  master: { min: 0, max: 1, def: 0.8 },
  cuemix: { min: 0, max: 1, def: 0 },
  hpvol: { min: 0, max: 1, def: 0.8 },
  smpvol: { min: 0, max: 1, def: 0.7 },
};
for (const dk of DECK_IDS) for (const [k, r] of Object.entries(DECK_AXES)) RANGES[`${dk}.${k}`] = r;

export const PITCH_RANGES = [8, 16, 50] as const;
/** Travel of both pitch faders in ± %. */
export function setPitchLimits(pct: number) {
  const r = DECK_AXES["pitch"];
  if (r) Object.assign(r, { min: -pct, max: pct });
}

export const BTN_KEYS = [
  "cue",
  "play",
  "sync",
  "keylock",
  "pfl",
  "nudgeP",
  "nudgeM",
  "hcdel",
  "loop1",
  "loop4",
  "loop8",
  "loopoff",
  "hc1",
  "hc2",
  "hc3",
  "hc4",
  "load",
  "echoToggle",
  "vinyl",
  "jogTouch",
  "padMode",
  "acapella",
  "instru",
  "stutter",
  "toStart",
  "hcdel1",
  "hcdel2",
  "hcdel3",
  "hcdel4",
  "pad1",
  "pad2",
  "pad3",
  "pad4",
] as const;

/** Per-deck buttons that exist only on a controller (no on-screen element). */
const DECK_HIDDEN = [
  "load",
  "echoToggle",
  "vinyl",
  "jogTouch",
  "padMode",
  "acapella",
  "instru",
  "stutter",
  "toStart",
  "hcdel1",
  "hcdel2",
  "hcdel3",
  "hcdel4",
  "pad1",
  "pad2",
  "pad3",
  "pad4",
] as const;

const DECK_LABELS: Record<string, string> = {
  vol: "Kanal-Lautstärke",
  gain: "Gain",
  hi: "EQ High",
  mid: "EQ Mid",
  lo: "EQ Low",
  filter: "Filter",
  echo: "Echo",
  pitch: "Pitch",
  jog: "Jogwheel",
  cue: "Cue",
  play: "Play/Pause",
  sync: "Sync",
  keylock: "Key-Lock",
  pfl: "Vorhören (PFL)",
  nudgeP: "Nudge schneller",
  nudgeM: "Nudge langsamer",
  hcdel: "Hot Cue löschen (DEL)",
  loop1: "Loop 1 Beat",
  loop4: "Loop 4 Beats",
  loop8: "Loop 8 Beats",
  loopoff: "Loop beenden",
  load: "Track laden",
  echoToggle: "Echo an/aus",
  vinyl: "Scratch-Modus (Vinyl) an/aus",
  jogTouch: "Jogwheel-Berührung (Scratch)",
  padMode: "Pad-Modus wechseln (Hot Cue ↔ Loops)",
  acapella: "ACAPEL: Low- und Mid-Kill",
  instru: "INSTRU: Mid-Kill",
  stutter: "Stutter (zurück zum Cue und weiterspielen)",
  toStart: "Zum Trackanfang",
};
const GLOBAL_LABELS: Record<string, string> = {
  xfader: "Crossfader",
  master: "Master-Lautstärke",
  cuemix: "Kopfhörer: Cue ↔ Master",
  hpvol: "Kopfhörer-Lautstärke",
  smpvol: "Sampler-Lautstärke",
  "lib.up": "Bibliothek: nach oben",
  "lib.down": "Bibliothek: nach unten",
  "lib.scroll": "Bibliothek: Browse-Encoder",
  fadefx: "Echo-Out: Lied mit Echo ausklingen lassen und zum anderen Deck überblenden",
  filterlow: "Filter-Regler steuert EQ Low",
  vinyl: "Scratch-Modus an/aus (beide Decks)",
  shift: "SHIFT-Taste (halten)",
};

/** German name of any control id, for menus, the setup assistant and the test mode. */
export function ctlLabel(id: string): string {
  const g = GLOBAL_LABELS[id];
  if (g) return g;
  if (/^smp\d+$/.test(id)) return `Sampler-Pad ${id.slice(3)}`;
  const [dk, k = ""] = id.split(".");
  const m = /^(hcdel|hc|pad)(\d)$/.exec(k);
  const name = m
    ? m[1] === "hcdel"
      ? `Hot Cue ${m[2]} löschen`
      : m[1] === "hc"
        ? `Hot Cue ${m[2]}`
        : `Pad ${m[2]} (Hot Cue / Loop / Sampler)`
    : (DECK_LABELS[k] ?? k);
  return `${name} · Deck ${dk}`;
}

/** Buttons that act on both decks or on the controller itself. */
export const GLOBAL_BTNS = ["fadefx", "filterlow", "vinyl"] as const;
/** Sampler pads (on screen in the mix view). */
export const SAMPLER_BTNS = Array.from({ length: 16 }, (_, i) => `smp${i + 1}`);

/** Targets without an on-screen element (MIDI only) — selectable in learn mode. */
export const HIDDEN_CTLS: readonly string[] = [
  ...DECK_IDS.flatMap((dk) => DECK_HIDDEN.map((k) => `${dk}.${k}`)),
  "lib.up",
  "lib.down",
  "lib.scroll",
  ...GLOBAL_BTNS,
  ...SAMPLER_BTNS,
  "shift",
];
export const HIDDEN_LABELS: Record<string, string> = Object.fromEntries(
  HIDDEN_CTLS.map((c) => [c, ctlLabel(c)]),
);

/** Everything that is neither an axis nor the browse encoder is a button. */
export const isBtnCtl = (id: string) => !RANGES[id] && id !== "lib.scroll";

const isEq = (id: string) => /\.(hi|mid|lo)$/.test(id);
/** Controls whose resting point sits in the middle of their travel. */
export const isBipolar = (id: string) => /\.(hi|mid|lo|filter|pitch|jog)$/.test(id);

/** Travel 0…1 → value. EQ is split so the centre is exactly 0 dB (−24 dB … 0 … +6 dB). */
export function posToValue(id: string, pos: number): number {
  const r = RANGES[id];
  if (!r) return 0;
  const p = clamp(pos, 0, 1);
  if (isEq(id)) return p < 0.5 ? r.min * (1 - p * 2) : r.max * (p - 0.5) * 2;
  return r.min + p * (r.max - r.min);
}

export function valueToPos(id: string, v: number): number {
  const r = RANGES[id];
  if (!r) return 0;
  if (isEq(id)) return clamp(v < 0 ? 0.5 * (1 - v / r.min) : 0.5 + (v / r.max) * 0.5, 0, 1);
  return clamp((v - r.min) / (r.max - r.min), 0, 1);
}
