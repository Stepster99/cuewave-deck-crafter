/** MIDI mapping model: pure functions, no browser APIs. */
import { clamp } from "@/audio/math";
import { isBipolar, isBtnCtl, posToValue, RANGES } from "@/controls/defs";

export type MapMode = "button" | "abs" | "relative";
export type MidiKind = "note" | "cc" | "pb";
export interface MapEntry {
  ctl: string;
  mode: MapMode;
}
/** Key = "note|cc|pb:channel:number". */
export type MidiMap = Record<string, MapEntry>;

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
  const rel =
    /\.jog$|^lib\.scroll$/.test(target) &&
    kind === "cc" &&
    (val < 10 || val > 117 || (val > 58 && val < 70));
  return rel ? "relative" : "abs";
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
  if (/\.(hi|mid|lo)$/.test(id)) return val < 64 ? r.min + (val / 63) * -r.min : ((val - 64) / 63) * r.max;
  return clamp(posToValue(id, val / 127), r.min, r.max);
}

/** Two's-complement style relative encoder value → signed ticks. */
export const relDelta = (val: number) => (val >= 64 ? val - 128 : val);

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
    if (!/^(note|cc|pb):\d+:\d+$/.test(k) || !v || typeof v !== "object") continue;
    const { ctl, mode } = v as { ctl?: unknown; mode?: unknown };
    if (typeof ctl === "string" && (mode === "button" || mode === "abs" || mode === "relative"))
      out[k] = { ctl, mode };
  }
  return out;
}
