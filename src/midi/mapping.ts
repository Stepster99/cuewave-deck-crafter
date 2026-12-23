/** MIDI mapping model: pure functions, no browser APIs. */
import { clamp } from "@/audio/math";
import { isBipolar, isBtnCtl, posToValue, RANGES } from "@/controls/defs";

/**
 * "relative" = two's complement ticks (1 / 127), "relative64" = ticks around 64 (65 / 63),
 * "abs14" = 14-bit CC pair: the key is the MSB (CC 0…31), the LSB arrives on CC + 32.
 */
export type MapMode = "button" | "abs" | "abs14" | "relative" | "relative64";
export type MidiKind = "note" | "cc" | "pb";
export interface MapEntry {
  ctl: string;
  mode: MapMode;
  /** Absolute controls only: reverse the direction (e.g. pitch faders built "upside down"). */
  invert?: boolean;
}
/** Key = "note|cc|pb:channel:number"; with the prefix "shift+" it applies while SHIFT is held. */
export type MidiMap = Record<string, MapEntry>;
export const SHIFT = "shift+";

/** A complete controller setup: assignments, the SHIFT keys and whether LEDs are driven. */
export interface Profile {
  map: MidiMap;
  /** Keys of the buttons that act as SHIFT while held. */
  shift: string[];
  ledFeedback: boolean;
}
export const emptyProfile = (): Profile => ({ map: {}, shift: [], ledFeedback: true });

/** While SHIFT is held the "shift+" entry wins; without one the normal entry applies. */
export const lookup = (map: MidiMap, key: string, shift: boolean): MapEntry | undefined =>
  (shift ? map[SHIFT + key] : undefined) ?? map[key];

export interface MidiMsg {
  kind: MidiKind;
  ch: number;
  num: number;
  /** 0…127 (pitch bend: 14 bit scaled to 0…127.99). */
  val: number;
  key: string;
}

export function parseMidi(data: ArrayLike<number>): MidiMsg | null {
  const st = data[0] ?? 0;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  const type = st & 0xf0;
  const ch = st & 0x0f;
  let kind: MidiKind;
  let num = d1;
  let val: number;
  if (type === 0x90 || type === 0x80) {
    kind = "note";
    val = type === 0x90 ? d2 : 0;
  } else if (type === 0xb0) {
    kind = "cc";
    val = d2;
  } else if (type === 0xe0) {
    kind = "pb";
    num = 0;
    val = ((d2 << 7) | d1) / 128;
  } else return null;
  return { kind, ch, num, val, key: `${kind}:${ch}:${num}` };
}

/** Which mode a freshly learned control gets. */
export function learnMode(target: string, kind: MidiKind, val: number): MapMode {
  if (isBtnCtl(target)) return "button";
  if (!/\.jog$|^lib\.scroll$/.test(target) || kind !== "cc") return "abs";
  if (val > 58 && val < 70) return "relative64";
  return val < 10 || val > 117 ? "relative" : "abs";
}

/** Adds an assignment; an axis target keeps only one source. */
export function assign(map: MidiMap, key: string, ctl: string, mode: MapMode): MidiMap {
  const next: MidiMap = {};
  for (const [k, m] of Object.entries(map)) if (!(m.ctl === ctl && mode !== "button")) next[k] = m;
  next[key] = { ctl, mode };
  return next;
}

/** Absolute controller value 0…127 → control value (centre detent for EQ, filter, pitch). */
export function absValue(id: string, val: number): number | null {
  const r = RANGES[id];
  if (!r) return null;
  if (isBipolar(id) && !id.endsWith(".jog") && Math.abs(val - 63.5) < 1.2) return 0;
  if (/\.(hi|mid|lo)$/.test(id))
    return val < 64 ? r.min + (val / 63) * -r.min : ((val - 64) / 63) * r.max;
  return clamp(posToValue(id, val / 127), r.min, r.max);
}

/** For the LSB half of a 14-bit CC pair (CC 32…63): the key of its MSB. */
export const msbKeyOf = (m: Pick<MidiMsg, "kind" | "ch" | "num">): string | undefined =>
  m.kind === "cc" && m.num >= 32 && m.num < 64 ? `cc:${m.ch}:${m.num - 32}` : undefined;

/**
 * Joins the two halves of a 14-bit CC pair. `parts` keeps [MSB, LSB] per MSB key;
 * returns 0…127.99 like pitch bend, or null while no MSB has arrived yet.
 */
export function value14(
  parts: Record<string, [number, number]>,
  key: string,
  half: "msb" | "lsb",
  val: number,
): number | null {
  const p = parts[key] ?? [-1, 0];
  const next: [number, number] = half === "msb" ? [val, p[1]] : [p[0], val];
  parts[key] = next;
  return next[0] < 0 ? null : ((next[0] << 7) | next[1]) / 128;
}

/** Two's-complement style relative encoder value → signed ticks. */
export const relDelta = (val: number) => (val >= 64 ? val - 128 : val);

/** Signed ticks of a relative encoder in either format. */
export const relTicks = (mode: MapMode, val: number) =>
  mode === "relative64" ? val - 64 : relDelta(val);

/** Message that switches the LED of a mapped button on or off (same note/CC, 127/0). */
export function ledMessage(key: string, on: boolean): number[] | null {
  const [kind, ch, num] = key.split(":");
  if (kind !== "note" && kind !== "cc") return null;
  return [(kind === "note" ? 0x90 : 0xb0) | Number(ch), Number(num), on ? 127 : 0];
}

export function sanitizeMap(raw: unknown): MidiMap {
  const out: MidiMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^(shift\+)?(note|cc|pb):\d+:\d+$/.test(k) || !v || typeof v !== "object") continue;
    const { ctl, mode, invert } = v as { ctl?: unknown; mode?: unknown; invert?: unknown };
    if (
      typeof ctl === "string" &&
      (mode === "button" ||
        mode === "abs" ||
        mode === "abs14" ||
        mode === "relative" ||
        mode === "relative64")
    )
      out[k] = invert === true ? { ctl, mode, invert: true } : { ctl, mode };
  }
  return out;
}

/** Accepts a bare mapping (old files) as well as a preset/export ({ map, shift, ledFeedback }). */
export function sanitizeProfile(raw: unknown): Profile {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!("map" in o)) return { ...emptyProfile(), map: sanitizeMap(o) };
  const shift = o["shift"];
  return {
    map: sanitizeMap(o["map"]),
    shift: Array.isArray(shift)
      ? shift.filter((k): k is string => typeof k === "string" && /^(note|cc):\d+:\d+$/.test(k))
      : [],
    ledFeedback: o["ledFeedback"] !== false,
  };
}
