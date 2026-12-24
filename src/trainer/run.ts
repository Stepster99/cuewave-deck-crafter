/**
 * Runs an exercise: watches decks and mixer (never moves a control for you), counts down and hands
 * the recorded movements to judge.ts. It only sets the stage: position, a 32-beat loop, bar phase.
 */
import { create } from "zustand";
import type { Deck } from "@/audio/Deck";
import { decks } from "@/audio/decks";
import { audioStats, savedSpeakerDelay } from "@/audio/engine";
import { keysMatch } from "@/audio/key";
import { beatOffset, faderGain } from "@/audio/math";
import { loadToDeck, setTempo } from "@/library/library";
import { log, useStore } from "@/store";
import {
  avgOff,
  bassA,
  bassB,
  headline,
  judge,
  judgeEar,
  judgeTaps,
  moved,
  streak,
  type Chip,
  type Frame,
  type Result,
  type Try,
} from "./judge";
import { check, lesson, LESSONS, NEEDED_GOOD, type Lesson, type Snap } from "./lessons";
import { BLOCK, partner, pickPair } from "./pair";

export type Help = 0 | 1 | 2;
/** Taps on the "1" and questions about the bass in one try. */
export const TAPS = 8;
export const ROUNDS = 8;
/** Movements are recorded from this beat on; whoever moves earlier may simply put it back. */
const EARLY = -8;

interface Progress {
  good: Record<string, number>;
  tries: Record<string, Try[]>;
  help: Help;
  last: string;
}
export interface TrainerState extends Progress {
  open: boolean;
  stage: "path" | "live" | "result";
  id: string;
  phase: "songs" | "setup" | "count" | "tap" | "ear";
  /** Songs phase: what is missing. */
  missing: string;
  /** Which of the lesson's preparations are done. */
  done: boolean[];
  /** Whole beats until (−) or since (+) the moment. */
  beat: number;
  /** Beat 0–31 inside the current part of song A. */
  block: number;
  note: string;
  /** The note is about a missed chance. */
  missed: boolean;
  paused: boolean;
  /** Easier goal until the next good try. */
  relaxed: boolean;
  taps: number;
  rounds: number;
  /** Last answer in the ear exercise. */
  answer: boolean | null;
  result: (Result & { head: string; goal: number; lessHelp: boolean; done: boolean }) | null;
}

const KEY = "webdj-trainer";
const saved = ((): Progress => {
  const none: Progress = { good: {}, tries: {}, help: 0, last: "" };
  try {
    return { ...none, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Progress>) };
  } catch {
    return none;
  }
})();

export const useTrainer = create<TrainerState>(() => ({
  ...saved,
  open: false,
  stage: "path",
  id: "",
  phase: "songs",
  missing: "",
  done: [],
  beat: 0,
  block: 0,
  note: "",
  missed: false,
  paused: false,
  relaxed: false,
  taps: 0,
  rounds: 0,
  answer: null,
  result: null,
}));
const get = useTrainer.getState;
const set = useTrainer.setState;
const save = () => {
  const { good, tries, help, last } = get();
  localStorage.setItem(KEY, JSON.stringify({ good, tries, help, last }));
};

export const isDone = (good: Record<string, number>, id: string) => (good[id] ?? 0) >= NEEDED_GOOD;
/** First exercise that is not finished yet (the last one once all are done). */
export const nextLesson = (good: Record<string, number>): Lesson => {
  const built = LESSONS.filter((l) => l.kind);
  return built.find((l) => !isDone(good, l.id)) ?? built[built.length - 1]!;
};
const EASE = 2;
export const goalOf = (l: Lesson, relaxed: boolean) => l.goal * (relaxed ? EASE : 1);

// ---- what the decks are doing -----------------------------------------------------
const ctl = (id: string) => useStore.getState().ctl[id] ?? 0;
function look(): Snap {
  const { A, B } = decks;
  const both = A.playing && B.playing && !!A.bpm && !!B.bpm;
  return {
    playA: A.playing,
    playB: B.playing,
    volA: ctl("A.vol"),
    volB: ctl("B.vol"),
    loA: ctl("A.lo"),
    loB: ctl("B.lo"),
    xf: ctl("xfader"),
    off: both ? beatOffset(B.pos(), B.beatLen(), B.grid, A.pos(), A.beatLen(), A.grid) : null,
    tempo: A.bpm * A.rate - B.bpm * B.rate,
  };
}
const mod = (a: number, n: number) => ((a % n) + n) % n;
const beatsAt = (d: Deck) => (d.pos() - d.grid) / d.beatLen();
const lastBeat = (d: Deck) => (d.duration - d.grid) / d.beatLen();
/** Beats a song needs from the start of a part on. */
const room = (l: Lesson) => (l.loop ? BLOCK : BLOCK * 3);

/** Start of the part a deck should practise in: where it is, or a quarter into the song. */
function partStart(d: Deck, l: Lesson): number {
  const here = Math.floor((beatsAt(d) + 0.05) / BLOCK) * BLOCK;
  const fitsIn = (b: number) => b >= 0 && b + room(l) <= lastBeat(d);
  if (d.playing && fitsIn(here)) return here;
  let b = Math.floor(lastBeat(d) / 4 / BLOCK) * BLOCK;
  while (b > 0 && !fitsIn(b)) b -= BLOCK;
  return b;
}
/** Puts the deck into a loop of one part. Stopped decks go to its start, running ones stay in time. */
function stage(d: Deck, l: Lesson) {
  const from = partStart(d, l);
  const at = d.playing ? from + mod(beatsAt(d), BLOCK) : from;
  const inside = beatsAt(d) >= from && beatsAt(d) < from + BLOCK;
  if (!d.playing || !inside) d.seek(d.grid + at * d.beatLen());
  d.setLoopAt(d.grid + from * d.beatLen(), BLOCK);
}
/** SYNC lines up the beats; this lines up the parts, so that both songs start a new one together. */
function alignParts() {
  const { A, B } = decks;
  if (!B.loop) return;
  const off = Math.round(mod(beatsAt(B), BLOCK) - mod(beatsAt(A), BLOCK));
  if (off) B.seek(B.loop.s + mod(beatsAt(B) - off, BLOCK) * B.beatLen());
}

function songProblem(l: Lesson): string {
  const names = l.b === "none" ? (["A"] as const) : (["A", "B"] as const);
  for (const n of names) {
    const d = decks[n];
    if (!d.duration && !d.title) return `Zieh ein Lied aus der Bibliothek auf Deck ${n}.`;
    if (!d.bpm || !d.duration)
      return `Lied ${n} wird noch untersucht. Das dauert ein paar Sekunden.`;
    if (lastBeat(d) < room(l)) return `Lied ${n} ist zu kurz zum Üben. Nimm ein längeres.`;
  }
  if (l.b === "none") return "";
  const { A, B } = decks;
  const range = useStore.getState().pitchRange;
  if (Math.abs((A.bpm * A.rate) / B.bpm - 1) * 100 > range)
    return `Die Lieder sind zu verschieden schnell. Nimm für Deck B eins mit etwa ${Math.round(A.bpm * A.rate)} BPM.`;
  return "";
}

/** "Passende Lieder laden": keeps the song on deck A when it is usable. */
export async function loadSongs() {
  const { tracks, pitchRange } = useStore.getState();
  const l = lesson(get().id);
  const a = tracks.find((t) => t.id === decks.A.trackId && t.bpm);
  const keep = a && !decks.B.playing ? partner(tracks, a, pitchRange) : null;
  const pair = a && keep ? ([a, keep] as const) : pickPair(tracks, pitchRange);
  if (!pair) {
    const single = tracks.find((t) => t.bpm && !t.bad);
    if (l.b === "none" && single) return loadToDeck("A", single);
    set({
      missing: tracks.length
        ? "Noch keine passenden Lieder gefunden. Warte, bis die BPM in der Liste stehen."
        : "Deine Bibliothek ist leer. Zieh zuerst einen Ordner mit Musik hinein.",
    });
    return;
  }
  if (!keep) await loadToDeck("A", pair[0]);
  if (l.b !== "none") await loadToDeck("B", pair[1]);
}

// ---- one exercise -----------------------------------------------------------------
let timer: ReturnType<typeof setInterval> | undefined;
let frames: Frame[] = [];
let b = 0; // beats relative to the moment, without jumps
let lastBlock = 0;
let songs = "";
let tapped: number[] = [];
let quiz: { two: boolean; said: boolean }[] = [];
let plan: boolean[] = [];
let answerTimer: ReturnType<typeof setTimeout> | undefined;

const songIds = () => `${decks.A.trackId}|${decks.B.trackId}`;

export function openTrainer(open: boolean) {
  if (!open) halt();
  set({ open, stage: "path", result: null });
}
export function selectLesson(id: string) {
  set({ id });
}
export function setHelp(help: Help) {
  set({ help });
  save();
}

/** `relaxed`: keep (undefined) or change the easier goal. */
export function startLesson(id: string, relaxed?: boolean) {
  halt();
  const l = lesson(id);
  if (!l.kind) return;
  set((s) => ({
    id,
    stage: "live",
    paused: false,
    relaxed: relaxed ?? (s.id === id && s.relaxed),
    result: null,
    note: "",
    last: id,
  }));
  save();
  toSetup();
  timer = setInterval(tick, 20);
}

/** Shows a note for a moment; it never covers up the next instruction for long. */
function say(note: string, missed = false) {
  set({ note, missed });
  setTimeout(() => {
    if (get().note === note && get().phase !== "setup") set({ note: "", missed: false });
  }, 5000);
}

function toSetup(note = "") {
  restoreBass();
  const l = lesson(get().id);
  frames = [];
  songs = songIds();
  const missing = songProblem(l);
  set({
    phase: missing ? "songs" : "setup",
    missing,
    done: l.setup.map(() => false),
    note,
    missed: false,
  });
  if (missing) return;
  stage(decks.A, l);
  if (l.b === "run") stage(decks.B, l);
}

/** Ends the exercise. The music plays on; only the trainer's loops are taken out. */
function halt() {
  if (!timer && get().stage !== "result") return;
  clearInterval(timer);
  timer = undefined;
  restoreBass();
  for (const d of [decks.A, decks.B]) if (d.loop?.beats === BLOCK) d.exitLoop();
}
export function toPath() {
  halt();
  set({ stage: "path", result: null });
}
export function enough() {
  openTrainer(false);
  log("Gut gemacht. Dein Fortschritt ist gespeichert.");
}
export function togglePause() {
  const paused = !get().paused;
  set({ paused });
  if (!paused) toSetup();
}

function tick() {
  const s = get();
  if (s.paused || s.stage !== "live") return;
  const l = lesson(s.id);
  if (songIds() !== songs) return toSetup();
  if (s.phase === "songs") {
    const missing = songProblem(l);
    if (!missing) toSetup();
    else if (missing !== s.missing && !s.missing.startsWith("Noch keine")) set({ missing });
    return;
  }
  keepLoops(l, s.phase === "setup");
  const now = look();
  const block = mod(beatsAt(decks.A), BLOCK);
  const step = Math.floor(block);
  if (step !== s.block) set({ block: step });
  const done = l.setup.map((id) => check(id).test(now));
  if (s.phase === "setup") {
    if (done.some((d, i) => d !== s.done[i])) set({ done });
    if (done.every(Boolean)) begin(l, block);
    return;
  }
  if (!now.playA) return toSetup("Lied A steht. Starte es wieder, dann geht es weiter.");
  if (s.phase !== "count") {
    if (done.some((d) => !d)) toSetup();
    return;
  }

  let d = block - lastBlock;
  if (d < -BLOCK / 2) d += BLOCK;
  if (d > BLOCK / 2) d -= BLOCK;
  lastBlock = block;
  b += d;
  if (!l.loop) stayInSong(l);
  const beat = Math.floor(b);
  if (beat !== s.beat) set({ beat });
  if (b < EARLY) {
    frames = [];
    if (done.some((x) => !x))
      toSetup("Das war noch zu früh. Stell es einfach zurück, gleich kommt die nächste Chance.");
    return;
  }
  frames.push({ ...now, b });
  if (!finished(l)) return;
  if (!moved(frames)) {
    frames = [];
    b -= BLOCK;
    set({ beat: Math.floor(b) });
    say(
      l.loop
        ? "Lied A läuft in einer Schleife. Du bekommst gleich die nächste Chance."
        : "Der nächste neue Teil kommt gleich. Das ist deine nächste Chance.",
      true,
    );
    return;
  }
  evaluate(l);
}

/** SYNC near the start of a loop jumps out of it: put the loop back. */
function keepLoops(l: Lesson, setup: boolean) {
  if (!l.loop && !setup) return;
  const { A, B } = decks;
  for (const d of l.b === "none" ? [A] : [A, B]) {
    if (d === B && l.b === "wait") {
      if (!B.playing) {
        const s = B.grid + partStart(B, l) * B.beatLen();
        if (Math.abs(B.pos() - s) > 0.01 || !B.loop) stage(B, l);
        continue;
      }
      if (B.loop || mod(beatsAt(B), BLOCK) > BLOCK - 2) continue; // slightly ahead of the loop
      stage(B, l);
    } else if (!d.loop || d.loop.beats !== BLOCK) stage(d, l);
  }
}

/** Lessons without a loop: shortly before the end both songs go back by whole parts. */
function stayInSong(l: Lesson) {
  if (b >= EARLY) return;
  for (const d of [decks.A, decks.B]) {
    if (!d.playing || beatsAt(d) - b + BLOCK <= lastBeat(d)) continue;
    const back = Math.floor((beatsAt(d) - partStartFresh(d, l)) / BLOCK) * BLOCK;
    if (back > 0) d.seek(d.pos() - back * d.beatLen());
  }
}
const partStartFresh = (d: Deck, l: Lesson) => {
  let p = Math.floor(lastBeat(d) / 4 / BLOCK) * BLOCK;
  while (p > 0 && p + room(l) > lastBeat(d)) p -= BLOCK;
  return p;
};

/** Everything is prepared: the countdown (or the game) starts. */
function begin(l: Lesson, block: number) {
  if (l.b === "run") alignParts();
  if (l.kind === "tap") {
    tapped = [];
    set({ phase: "tap", taps: 0, note: "" });
    return;
  }
  if (l.kind === "ear") {
    quiz = [];
    plan = Array.from({ length: ROUNDS }, (_, i) => i % 2 === 0);
    for (let i = plan.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [plan[i], plan[j]] = [plan[j]!, plan[i]!];
    }
    set({ phase: "ear", rounds: 0, answer: null, note: "" });
    playRound();
    return;
  }
  if (!l.loop) for (const d of [decks.A, decks.B]) d.exitLoop();
  frames = [];
  lastBlock = block;
  b = block - BLOCK;
  if (b > EARLY - 4) b -= BLOCK; // too close: take the next part
  set({ phase: "count", beat: Math.floor(b), note: "" });
}

function finished(l: Lesson): boolean {
  const f = frames[frames.length - 1]!;
  const lately = (beats: number, is: (x: Frame) => boolean) =>
    f.b - (frames[0]?.b ?? f.b) >= beats && frames.every((x) => x.b < f.b - beats || is(x));
  const swapped = (x: Frame) => !bassA(x) && bassB(x);
  switch (l.kind) {
    case "start":
      return f.b >= 6 || (f.playB && lately(1, (x) => x.playB));
    case "low":
      return f.b >= 24 || (f.b >= 15 && frames.some((x) => !bassA(x)) && lately(2, bassA));
    case "fade":
      return f.b >= 20;
    case "full":
      return f.b >= 36;
    case "mix":
      return f.b >= 24 || (f.b >= 2 && f.xf >= 0.95 && lately(2, swapped));
    default:
      return f.b >= 8 || (f.b >= 1 && lately(2, swapped));
  }
}

function evaluate(l: Lesson) {
  const { A, B } = decks;
  const len = A.beatLen() / A.rate;
  const goal = goalOf(l, get().relaxed);
  if (l.kind === "start" && B.loop) {
    // B's own clock says exactly when it started, better than the moment we noticed.
    const since = mod((B.pos() - B.loop.s) / B.beatLen(), BLOCK) * (B.beatLen() / B.rate / len);
    const hit = frames.find((x) => x.playB);
    if (hit) hit.b = b - since;
  }
  finish(l, judge(l, frames, len, goal), goal);
}

const decibel = (v: number) => 20 * Math.log10(Math.max(1e-4, v));
const loudness = (n: "A" | "B") => {
  const d = decks[n];
  return d.loud === undefined
    ? null
    : d.loud + decibel(d.levelGain() * ctl(`${n}.gain`) * faderGain(ctl(`${n}.vol`)));
};
/** What else can be said about the two songs (does not decide whether a try is good). */
function facts(l: Lesson): Chip[] {
  if (l.kind !== "swap" && l.kind !== "mix" && l.kind !== "fade" && l.kind !== "full") return [];
  const out: Chip[] = [];
  const { A, B } = decks;
  if (l.kind !== "full") {
    const off = Math.round(avgOff(frames));
    out.push({
      label: "Takt",
      text: off < 3 ? "Genau zusammen" : `${off} ms daneben`,
      ok: off < 40,
    });
  }
  const la = loudness("A");
  const lb = loudness("B");
  if (la !== null && lb !== null) {
    const diff = lb - la;
    const ok = Math.abs(diff) < 3;
    out.push({
      label: "Lautstärke",
      text: ok ? "Gleich laut" : `Lied ${diff > 0 ? "B" : "A"} ist lauter`,
      ok,
    });
  }
  if (A.key && B.key) {
    const ok = keysMatch(A.key, B.key);
    out.push({ label: "Tonart", text: ok ? "Passt" : "Passt nicht gut", ok });
  }
  return out;
}

function finish(l: Lesson, r: Result, goal: number) {
  clearInterval(timer);
  timer = undefined;
  restoreBass();
  const s = get();
  const tries = [
    ...(s.tries[l.id] ?? []),
    { v: r.value, ok: r.ok, d: new Date().toDateString() },
  ].slice(-50);
  const good = (s.good[l.id] ?? 0) + (r.ok ? 1 : 0);
  const chips = [...r.chips, ...facts(l)].sort((x, y) => Number(y.ok) - Number(x.ok));
  set({
    stage: "result",
    tries: { ...s.tries, [l.id]: tries },
    good: { ...s.good, [l.id]: good },
    relaxed: s.relaxed && !r.ok,
    result: {
      ...r,
      chips,
      goal,
      head: headline(tries, good, NEEDED_GOOD),
      lessHelp: r.ok && streak(tries, true) >= 2 && s.help < 2 && !l.blind && l.kind !== "ear",
      done: good >= NEEDED_GOOD,
    },
  });
  save();
}

/** "Leichter machen": more help first, then more time, then a smaller exercise. */
export function easier() {
  const s = get();
  const l = lesson(s.id);
  if (s.help > 0 && !l.blind && l.kind !== "ear") {
    setHelp((s.help - 1) as Help);
    say("Du bekommst jetzt mehr Hilfe.");
  } else if (!s.relaxed) {
    set({ relaxed: true });
    say("Das Ziel ist jetzt doppelt so weit. Lass dir Zeit.");
  } else if (l.easier) {
    startLesson(l.easier, false);
    say(`Erst einmal kleiner: „${lesson(l.easier).name}“.`);
  } else say("Leichter geht es nicht. Hör erst einmal nur zu und zähl mit.");
}

// ---- "Die 1 hören" ------------------------------------------------------------------
export function tapOne() {
  const s = get();
  if (s.phase !== "tap" || s.paused || s.stage !== "live") return;
  const { A } = decks;
  // You hear the music a little later than the app plays it.
  const delay = (audioStats().latency + savedSpeakerDelay()) / 1000;
  tapped.push(beatsAt(A) - (delay * A.rate) / A.beatLen());
  set({ taps: tapped.length });
  if (tapped.length < TAPS) return;
  const l = lesson(s.id);
  const goal = goalOf(l, s.relaxed);
  finish(l, judgeTaps(tapped, A.beatLen() / A.rate, goal), goal);
}
/** The song's "1" is where it was tapped, not where the app thought. */
export function moveOne() {
  const r = get().result;
  if (!r?.one) return;
  const { A } = decks;
  const { one: _one, ...rest } = r;
  void setTempo("A", { grid: A.grid + r.one * A.beatLen() });
  set({ result: rest });
  log("Die „1“ von Lied A ist jetzt dort, wo du sie gehört hast.");
}

// ---- "Doppelten Bass hören" -----------------------------------------------------------
function playRound() {
  decks.B.setEq("lo", plan[quiz.length] ? 0 : -24); // the knob on the screen must not give it away
}
function restoreBass() {
  clearTimeout(answerTimer);
  if (get().phase === "ear") decks.B.setEq("lo", ctl("B.lo"));
}
export function answerBass(said: boolean) {
  const s = get();
  const two = plan[quiz.length];
  if (s.phase !== "ear" || s.answer !== null || s.paused || s.stage !== "live") return;
  if (two === undefined) return;
  quiz.push({ two, said });
  set({
    rounds: quiz.length,
    answer: two === said,
    note: `${two === said ? "Richtig" : "Nicht ganz"}, das ${two ? "waren zwei Bässe" : "war ein Bass"}.`,
  });
  answerTimer = setTimeout(() => {
    if (quiz.length >= ROUNDS) {
      const l = lesson(get().id);
      const goal = goalOf(l, get().relaxed);
      finish(l, judgeEar(quiz, goal), goal);
      return;
    }
    set({ answer: null, note: "" });
    playRound();
  }, 1600);
}
