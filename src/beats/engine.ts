/**
 * Beats and samples that lock onto the running song. Every 25 ms the steps of the next 150 ms are
 * placed on the audio clock, using the exact position, speed and beat map of the leading deck.
 */
import { Deck } from "@/audio/Deck";
import { decks } from "@/audio/decks";
import { ctx, master, resume } from "@/audio/engine";
import { cleanBuffer } from "@/audio/clean";
import { keyRoot } from "@/audio/key";
import { detectBPM } from "@/audio/analysis";
import type { DeckId } from "@/controls/defs";
import { allSamples, deleteSample, putSample, type StoredSample } from "@/library/db";
import { log, useStore } from "@/store";
import { beatIndex, beatTime } from "./beatmap";
import { loopBeats } from "./loops";
import { prepareDeck } from "./prepare";
import { renderDrum, renderRiser, type Drum } from "./sounds";
import { noLayers, useBeats } from "./store";
import { bassStep, LAYERS, stepLevel, styleById, styleFor, type Layer, type Style } from "./styles";

const AHEAD = 0.15;

const bus = ctx.createGain();
bus.gain.value = 0.7 * 0.7;
bus.connect(master);
export const setBeatsVolume = (v: number) => {
  bus.gain.setTargetAtTime(v * v, ctx.currentTime, 0.01);
};

const cache = new Map<Drum, AudioBuffer>();
function toBuffer(d: Float32Array) {
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
  return b;
}
function drum(name: Drum) {
  let b = cache.get(name);
  if (!b) cache.set(name, (b = toBuffer(renderDrum(name, ctx.sampleRate))));
  return b;
}
function play(buf: AudioBuffer, when: number, level: number, rate = 1, offset = 0, len?: number) {
  const s = ctx.createBufferSource();
  const g = ctx.createGain();
  s.buffer = buf;
  s.playbackRate.value = rate;
  const at = Math.max(when, ctx.currentTime);
  if (offset || len !== undefined) {
    // slice of a loop: tiny fades that overlap with the neighbouring slices
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.004);
    if (len !== undefined) {
      g.gain.setValueAtTime(level, at + len);
      g.gain.linearRampToValueAtTime(0, at + len + 0.004);
    }
  } else g.gain.value = level;
  s.connect(g).connect(bus);
  s.start(at, offset);
  if (len !== undefined) s.stop(at + len + 0.01);
  return { s, g };
}

// ---- clock -------------------------------------------------------------------
export interface Clock {
  /** Beat position right now; multiples of 4 are the "1". */
  beat: number;
  /** Audio time at which a beat sounds. */
  time: (beat: number) => number;
  bpm: number;
  source: DeckId | "";
}
export function deckClock(dk: DeckId): Clock | null {
  const d = decks[dk];
  if (!d.bpm) return null;
  const now = ctx.currentTime;
  const pos = d.pos();
  const m = d.map;
  if (m)
    return {
      beat: beatIndex(m, pos),
      time: (b) => now + (beatTime(m, b) - pos) / d.speed,
      bpm: m.bpm * d.speed,
      source: dk,
    };
  const len = 60 / d.bpm;
  return {
    beat: (pos - d.grid) / len,
    time: (b) => now + (d.grid + b * len - pos) / d.speed,
    bpm: d.bpm * d.speed,
    source: dk,
  };
}
/** Clock of its own when no deck plays: goes on where the last song stopped. */
const own = { beat: 0, at: 0, bpm: 124 };
const ownClock = (): Clock => ({
  beat: own.beat + ((ctx.currentTime - own.at) * own.bpm) / 60,
  time: (b) => own.at + ((b - own.beat) * 60) / own.bpm,
  bpm: own.bpm,
  source: "",
});

let forced: DeckId | null = null;
/** The auto mix says which song leads; null = decide by crossfader and playing decks. */
export const leadWith = (dk: DeckId | null) => {
  forced = dk;
};
let lead: DeckId = "A";
export function leadDeck(): DeckId | null {
  if (forced) return decks[forced].playing ? forced : null;
  const a = decks.A.playing;
  const b = decks.B.playing;
  if (a && b) {
    const x = useStore.getState().ctl["xfader"] ?? 0.5;
    if (x < 0.4) lead = "A";
    else if (x > 0.6) lead = "B";
  } else if (a || b) lead = a ? "A" : "B";
  else return null;
  return lead;
}
export function clock(): Clock {
  const dk = leadDeck();
  const c = dk ? deckClock(dk) : null;
  if (!c) return ownClock();
  Object.assign(own, { beat: c.beat, at: ctx.currentTime, bpm: c.bpm });
  return c;
}

// ---- own samples ---------------------------------------------------------------
interface Loaded {
  buf: AudioBuffer;
  /** Beats of a loop (0 = one-shot). */
  beats: number;
}
const loaded: (Loaded | null)[] = [null, null, null, null];

async function assign(s: StoredSample) {
  const i = s.slot;
  const buf = await ctx.decodeAudioData(s.data.slice(0));
  cleanBuffer(buf);
  // The tempo search needs some length: look at the sample several times in a row.
  const one = buf.getChannelData(0);
  const times = Math.max(1, Math.ceil(24 / buf.duration));
  const row = new Float32Array(one.length * times);
  for (let k = 0; k < times; k++) row.set(one, k * one.length);
  const l = loopBeats(buf.duration, detectBPM(row, buf.sampleRate, buf.duration * times));
  // Shouts are short; a loop is cut to a whole number of bars at a tempo that is really in it.
  const loop = !!l.beats && (s.loop ?? (buf.duration > 1.6 && l.off < 0.02));
  loaded[i] = { buf, beats: loop ? l.beats : 0 };
  useBeats.setState((b) => ({
    own: b.own.map((x, k) =>
      k === i ? { name: s.name, loop, bpm: loop ? Math.round(l.bpm * 10) / 10 : 0 } : x,
    ),
  }));
  return { loop, bpm: l.bpm };
}
export async function setOwnSample(slot: number, file: File) {
  const s: StoredSample = {
    slot,
    name: file.name.replace(/\.[^.]+$/, ""),
    data: await file.arrayBuffer(),
  };
  try {
    const r = await assign(s);
    await putSample(s);
    log(
      r.loop
        ? `„${s.name}“: Loop mit ${r.bpm.toFixed(1)} BPM erkannt, läuft im Takt des Lieds mit`
        : `„${s.name}“ liegt auf dem Pad`,
    );
  } catch {
    log(`„${file.name}“ ist keine lesbare Audiodatei`);
  }
}
export async function clearOwnSample(slot: number) {
  loaded[slot] = null;
  useBeats.setState((b) => ({
    own: b.own.map((x, k) => (k === slot ? null : x)),
    ownOn: b.ownOn.map((x, k) => (k === slot ? false : x)),
  }));
  await deleteSample(slot);
}
export async function restoreSamples() {
  for (const s of await allSamples()) await assign(s).catch(() => {});
}

// ---- sequencer --------------------------------------------------------------------
let lastTime = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let quietSince = 0;
/** Called at the start of every bar (auto mix changes the layers there). */
let onBar: ((bar: number, c: Clock) => void) | null = null;
export const setOnBar = (f: typeof onBar) => {
  onBar = f;
};
let style: Style = styleById("house")!;

function playStep(step: number, when: number, len: number, c: Clock) {
  const { layers } = useBeats.getState();
  const at = when + (step % 2 ? style.swing * len : 0);
  for (const l of LAYERS) {
    if (!layers[l]) continue;
    if (l === "bass") {
      const semi = bassStep(style.bass, step);
      if (semi === null) continue;
      const d = c.source ? decks[c.source] : null;
      const root = (d && keyRoot(d.key)) ?? 9; // A when unknown
      // E1…Es2, moved by the song's pitch change
      const note = ((root - 4 + 12) % 12) + 4 - 9;
      play(drum("bass"), at, 0.75, 2 ** ((note + semi) / 12) * (d && !d.keylock ? d.speed : 1));
    } else
      for (const [name, pattern] of style.layers[l]) {
        const v = stepLevel(pattern, step);
        if (v) play(drum(name), at, v);
      }
  }
}

function startSlices(bar: number, c: Clock) {
  const { ownOn } = useBeats.getState();
  ownOn.forEach((on, i) => {
    const s = loaded[i];
    if (!on || !s?.beats) return;
    const from = c.time(bar * 4);
    const len = c.time(bar * 4 + 4) - from;
    const part = (s.buf.duration * 4) / s.beats;
    const k = ((bar % (s.beats / 4)) + s.beats / 4) % (s.beats / 4);
    play(s.buf, from, 0.8, part / len, k * part, len);
  });
}

const active = () => {
  const b = useBeats.getState();
  return !!onBar || LAYERS.some((l) => b.layers[l]) || b.ownOn.some(Boolean);
};

function tick() {
  const dk = leadDeck();
  if (!active()) {
    quietSince ||= performance.now();
    if (performance.now() - quietSince > 2000) {
      clearInterval(timer);
      timer = undefined;
      useBeats.setState({ step: -1, lock: "none", source: "" });
    }
  } else quietSince = 0;
  const c = clock();
  const st = useBeats.getState();
  const want = st.style === "auto" ? styleFor(c.bpm) : (styleById(st.style) ?? style);

  // Exact beats of the leading song: made on demand, until then the simple grid is used.
  let lock: "none" | "working" | "ok" | "weak" = "none";
  if (dk) {
    const d = decks[dk];
    if (d.map) lock = d.map.confidence > 0.2 ? "ok" : "weak";
    else if (d.mapFailed)
      lock = "weak"; // simple grid; trying again 40 times a second would choke the app
    else {
      lock = "working";
      prepareDeck(dk).catch(() => {});
    }
  }
  const now = ctx.currentTime;
  for (let s = Math.ceil(c.beat * 4 - 0.001); ; s++) {
    const when = c.time(s / 4);
    if (when > now + AHEAD) break;
    const len = 15 / c.bpm;
    // Loops and jumps of the song move the beat position: never play the same moment twice.
    if (when < lastTime + 0.5 * len) continue;
    const step = ((s % 16) + 16) % 16;
    if (step === 0) {
      style = want;
      if (st.current !== style.id) useBeats.setState({ current: style.id });
      onBar?.(Math.round(s / 16), c);
      startSlices(Math.round(s / 16), c);
    }
    // Beats wait for a song's exact map instead of rattling along next to it.
    if (lock !== "working") playStep(step, when, len, c);
    lastTime = when;
  }
  const step = active() ? ((Math.floor(c.beat * 4) % 16) + 16) % 16 : -1;
  const bpm = Math.round(c.bpm * 10) / 10;
  const p = useBeats.getState();
  if (p.step !== step || p.bpm !== bpm || p.source !== c.source || p.lock !== lock)
    useBeats.setState({ step, bpm, source: c.source, lock });
}

export function wake() {
  resume();
  if (timer) return;
  quietSince = 0;
  lastTime = 0;
  if (!leadDeck()) Object.assign(own, { beat: -0.1, at: ctx.currentTime });
  timer = setInterval(tick, 25);
  tick();
}

export function setLayer(l: Layer, on: boolean) {
  if (useBeats.getState().layers[l] === on) return;
  useBeats.setState((s) => ({ layers: { ...s.layers, [l]: on } }));
  if (on) wake();
}
export const setLayers = (on: readonly Layer[]) =>
  useBeats.setState({
    layers: { ...noLayers(), ...Object.fromEntries(on.map((l) => [l, true])) },
  });
export function setStyle(id: string) {
  localStorage.setItem("webdj-style", id);
  useBeats.setState({ style: id });
}
export function allOff() {
  useBeats.setState({ layers: noLayers(), ownOn: [false, false, false, false] });
}

// ---- pads ----------------------------------------------------------------------------
export type Fx = "riser" | "impact" | "airhorn" | "siren" | "fill" | "crash" | "crowd";
const FX_LEVEL: Partial<Record<Fx, number>> = { impact: 0.9, airhorn: 0.8, siren: 0.8, crowd: 0.9 };

/** Next beat (or any other division) that can still be reached. */
const nextTime = (c: Clock, every: number) => {
  let b = Math.ceil(c.beat / every) * every;
  while (c.time(b) < ctx.currentTime + 0.01) b += every;
  return b;
};
/** Riser that ends exactly on a beat, followed by the drop. */
export function riserTo(c: Clock, beat: number, len: number) {
  const from = c.time(beat - len);
  const end = c.time(beat);
  play(toBuffer(renderRiser(ctx.sampleRate, end - from)), from, 0.8);
  play(drum("impact"), end, 0.9);
  play(drum("crash"), end, 0.7);
}
/** Snare roll over one bar that ends in a crash. */
export function fillTo(c: Clock, beat: number) {
  const steps = [0, 2, 4, 6, 8, 9, 10, 11, 12, 12.5, 13, 13.5, 14, 14.5, 15, 15.5];
  for (const s of steps) play(drum("snare"), c.time(beat - 4 + s / 4), 0.25 + (0.55 * s) / 16);
  play(drum("crash"), c.time(beat), 0.8);
}
export function fxAt(fx: Exclude<Fx, "riser" | "fill">, when: number) {
  play(drum(fx), when, FX_LEVEL[fx] ?? 0.8);
}
export function trigger(fx: Fx) {
  resume();
  const c = clock();
  const running = !!leadDeck() || !!timer;
  if (fx === "riser" || fx === "fill") {
    const every = fx === "riser" ? 16 : 4;
    let end = nextTime(c, every);
    const min = fx === "riser" ? 6 : 4;
    if (!running) end = c.beat + min + 0.1;
    while (end - c.beat < min) end += every;
    if (fx === "riser") riserTo(c, end, end - c.beat - 0.05);
    else fillTo(c, end);
    return;
  }
  fxAt(fx, running && Deck.quantize ? c.time(nextTime(c, 1)) : ctx.currentTime);
}
export function playOwn(i: number, when?: number) {
  const s = loaded[i];
  if (!s) return;
  resume();
  const c = clock();
  const running = !!leadDeck() || !!timer;
  play(s.buf, when ?? (running && Deck.quantize ? c.time(nextTime(c, 1)) : ctx.currentTime), 0.9);
}

export interface PadDef {
  kind: "layer" | "fx" | "own";
  label: string;
  layer?: Layer;
  fx?: Fx;
  own?: number;
}
/** Pads 1–4 lie on the controller's left pads, 5–8 on the right ones (pad mode SAMPLER). */
export const PADS: PadDef[] = [
  { kind: "layer", label: "Kick", layer: "kick" },
  { kind: "layer", label: "Clap", layer: "clap" },
  { kind: "layer", label: "Hi-Hats", layer: "hats" },
  { kind: "layer", label: "Percussion", layer: "perc" },
  { kind: "fx", label: "Riser + Drop", fx: "riser" },
  { kind: "fx", label: "Air Horn", fx: "airhorn" },
  { kind: "fx", label: "Sirene", fx: "siren" },
  { kind: "fx", label: "Jubel", fx: "crowd" },
  { kind: "layer", label: "Bass", layer: "bass" },
  { kind: "fx", label: "Wirbel", fx: "fill" },
  { kind: "fx", label: "Crash", fx: "crash" },
  { kind: "fx", label: "Drop-Knall", fx: "impact" },
  { kind: "own", label: "", own: 0 },
  { kind: "own", label: "", own: 1 },
  { kind: "own", label: "", own: 2 },
  { kind: "own", label: "", own: 3 },
];
export function hitPad(i: number) {
  const p = PADS[i];
  if (!p) return;
  if (p.layer) setLayer(p.layer, !useBeats.getState().layers[p.layer]);
  else if (p.fx) trigger(p.fx);
  else if (p.own !== undefined) {
    const n = p.own;
    if (loaded[n]?.beats) {
      useBeats.setState((s) => ({ ownOn: s.ownOn.map((x, k) => (k === n ? !x : x)) }));
      if (useBeats.getState().ownOn[n]) wake();
    } else playOwn(n);
  }
  if (p.kind !== "layer") useBeats.setState((s) => ({ flash: { ...s.flash, [i]: Date.now() } }));
}
export function padOn(i: number): boolean {
  const p = PADS[i];
  const s = useBeats.getState();
  if (p?.layer) return s.layers[p.layer];
  if (p?.own !== undefined && s.ownOn[p.own]) return true;
  return Date.now() - (s.flash[i] ?? 0) < 250;
}
