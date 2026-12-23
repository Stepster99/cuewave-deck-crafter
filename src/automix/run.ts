/**
 * Auto mix: plays the chosen songs one after the other on decks A and B, moves the real faders and
 * knobs, adds beats and effects and records the result. All starts are placed on the audio clock,
 * so transitions stay exact even when the computer is busy.
 */
import type { Deck } from "@/audio/Deck";
import { decks } from "@/audio/decks";
import { ctx, resume } from "@/audio/engine";
import { clamp } from "@/audio/math";
import { startRecording, stopRecording } from "@/audio/recorder";
import { beatIndex, beatTime, type BeatMap } from "@/beats/beatmap";
import {
  allOff,
  deckClock,
  fillTo,
  fxAt,
  leadWith,
  playOwn,
  riserTo,
  setLayers,
  setOnBar,
  wake,
  type Clock,
} from "@/beats/engine";
import { prepareDeck } from "@/beats/prepare";
import { useBeats } from "@/beats/store";
import { setCtl, setXfadeCurve } from "@/controls/actions";
import { DECK_IDS, otherDeck, type DeckId } from "@/controls/defs";
import type { Track } from "@/library/db";
import { loadToDeck } from "@/library/library";
import { askConfirm, log, useStore } from "@/store";
import {
  layersFor,
  orderSongs,
  planCut,
  planTransition,
  type Cut,
  type Energy,
  type Transition,
} from "./plan";
import { useAuto } from "./store";

/** Below this the beat is too vague to lay other beats on top. */
const CLEAR = 0.2;
/** Transition starts are fixed this far ahead (seconds). */
const FIX = 0.4;

interface Part {
  dk: DeckId;
  d: Deck;
  track: Track;
  map: BeatMap;
  cut: Cut;
}
interface Mix {
  tr: Transition;
  /** Beat of the leading song at which the transition starts, and its audio time. */
  from: number;
  at: number;
  /** Speed (%) of the incoming deck. */
  pitch: number;
}
interface Run {
  cur: Part;
  next: Part | null;
  /** The next song is being loaded. */
  loading: boolean;
  mix: Mix | null;
  /** Next transition as announced (riser already placed). */
  planned: { tr: Transition; from: number } | null;
  /** Effects of the coming transition are placed. */
  announced: boolean;
  count: number;
  /** Beats after a transition over which the tempo returns to the song's own. */
  glide: { from: number; pitch: number } | null;
  /** "Nächstes Lied" was pressed: change at this beat. */
  skipTo: number | null;
  ending: boolean;
  timer: ReturnType<typeof setInterval>;
  curve: "soft" | "normal" | "cut";
  /** The auto mix started the recording and ends it, too. */
  recording: boolean;
}
let run: Run | null = null;
let starting = 0;

const trackOf = (id: number | undefined) => useStore.getState().tracks.find((t) => t.id === id);
const say = (status: string) => {
  if (useAuto.getState().status !== status) useAuto.setState({ status });
};

function neutral(dk: DeckId) {
  for (const [k, v] of Object.entries({ vol: 0.9, hi: 0, mid: 0, lo: 0, filter: 0, echo: 0 }))
    setCtl(`${dk}.${k}`, v);
  decks[dk].setKeylock(false); // exact playback works without it; the tempo changes only a little
  decks[dk].exitLoop();
}

/** Loads a song, measures its beats and decides which part is played. */
async function prepare(dk: DeckId, track: Track): Promise<Part> {
  const d = decks[dk];
  if (d.playing) d.stop();
  await loadToDeck(dk, track);
  if (d.trackId !== track.id) throw new Error(useStore.getState().log);
  const map = await prepareDeck(dk);
  neutral(dk);
  setCtl(`${dk}.pitch`, 0);
  // same loudness for every song
  setCtl(`${dk}.gain`, clamp(0.2 / (map.loud || 0.2), 0.6, 1.6));
  return { dk, d, track, map, cut: planCut(map, useAuto.getState().length) };
}

export async function startAuto() {
  if (run || useAuto.getState().running) return;
  const token = ++starting;
  let songs = useAuto
    .getState()
    .songs.map(trackOf)
    .filter((t): t is Track => !!t && !t.bad);
  if (!songs.length) return;
  if (decks.A.playing || decks.B.playing) {
    if (!(await askConfirm("Es läuft gerade Musik. Auto-Mix trotzdem starten?", "Starten"))) return;
    decks.A.stop();
    decks.B.stop();
  }
  resume();
  if (useAuto.getState().sort) songs = orderSongs(songs);
  useAuto.setState({ songs: songs.map((t) => t.id), running: true, index: 0, next: null });
  allOff();
  let recording = false;
  try {
    const cur = await firstPlayable("A", 0, () => token === starting);
    if (token !== starting) return;
    if (!cur) throw new Error("Keins der Lieder lässt sich abspielen");
    const curve = useStore.getState().xfCurve;
    if (curve !== "soft") setXfadeCurve("soft");
    setCtl("xfader", 0);
    recording = useAuto.getState().record && !useStore.getState().recording;
    if (recording) await startRecording();
    if (token !== starting) return;
    if (!cur.d.startAt(ctx.currentTime + 0.15, Math.max(0, beatTime(cur.map, cur.cut.in))))
      throw new Error("Wiedergabe nicht möglich");
    run = {
      cur,
      next: null,
      loading: false,
      mix: null,
      planned: null,
      announced: false,
      recording,
      count: 0,
      glide: null,
      skipTo: null,
      ending: false,
      curve,
      timer: setInterval(tick, 40),
    };
    leadWith("A");
    setOnBar(arrange);
    wake();
  } catch (e) {
    finish(e instanceof Error ? e.message : String(e));
    if (recording) void stopRecording();
  }
}

/** Skips songs that cannot be read. */
async function firstPlayable(dk: DeckId, from: number, alive: () => boolean): Promise<Part | null> {
  const { songs } = useAuto.getState();
  for (let i = from; i < songs.length; i++) {
    const t = trackOf(songs[i]);
    if (!t) continue;
    say(`„${t.name}“ wird vorbereitet …`);
    try {
      const p = await prepare(dk, t);
      if (!alive()) return null;
      useAuto.setState((s) => ({ songs: [...s.songs.slice(0, from), ...s.songs.slice(i)] }));
      return p;
    } catch (e) {
      if (!alive()) return null;
      log(`Übersprungen: ${t.name} (${e instanceof Error ? e.message : e})`);
    }
  }
  if (alive()) useAuto.setState((s) => ({ songs: s.songs.slice(0, from) }));
  return null;
}

const clear = (p: Part) => p.map.confidence >= CLEAR;

// ---- beats and shouts, decided at the start of every bar ----------------------------------
function arrange(bar: number, c: Clock) {
  const r = run;
  if (!r || r.ending) return;
  const m = r.cur.map;
  const { energy } = useAuto.getState();
  const both = !r.mix || !r.next || (clear(r.cur) && clear(r.next));
  setLayers(
    layersFor(energy, {
      bar,
      since: bar - r.cur.cut.in / 4,
      mixing: r.mix?.tr.kind === "blend",
      quiet: (m.bars[bar] ?? 0) < 0.6 * m.loud,
      clear: clear(r.cur) && both && r.mix?.tr.kind !== "echo",
    }),
  );
  // Own shouts now and then, at the start of a phrase.
  if ((energy === "party" || energy === "full") && !r.mix && (bar - m.phrase) % 16 === 8) {
    const shouts = useBeats.getState().own.flatMap((s, i) => (s && !s.loop ? [i] : []));
    const pick = shouts[Math.floor(bar / 16) % (shouts.length || 1)];
    if (pick !== undefined) playOwn(pick, c.time(bar * 4));
  }
}

// ---- transitions -----------------------------------------------------------------------------
function loadNext(r: Run) {
  const i = useAuto.getState().index + 1;
  if (r.loading || r.next || i >= useAuto.getState().songs.length) return;
  r.loading = true;
  void firstPlayable(otherDeck(r.cur.dk), i, () => run === r).then((p) => {
    r.loading = false;
    if (run === r) r.next = p;
  });
}
const info = (p: Part, bpm: number) => ({ bpm, key: p.d.key, clear: clear(p) });

/** Beat of the leading song at which the change is felt (basses swap, new song hits). */
const hit = (p: { tr: Transition; from: number }) =>
  p.from + (p.tr.kind === "blend" ? p.tr.beats / 2 : p.tr.beats);

/** Effects that lead into the change; placed on the clock eight beats ahead. */
function announce(r: Run, c: Clock) {
  const p = r.mix ?? r.planned;
  if (!p || r.announced) return;
  const target = hit(p);
  if (c.time(target - 8) - ctx.currentTime > FIX) return;
  r.announced = true;
  const { energy } = useAuto.getState();
  if (energy === "off" || energy === "soft" || !clear(r.cur)) return;
  if (p.tr.kind !== "echo") riserTo(c, target, clamp(target - c.beat - 0.1, 1, 8));
  if (p.tr.kind === "drop") fillTo(c, target);
  if (r.count % 3 === 1) fxAt("airhorn", c.time(target));
  else if (r.count % 3 === 2) fxAt("crowd", c.time(target - 2));
}

function begin(r: Run, c: Clock) {
  const { next, planned } = r;
  if (!next || !planned) return;
  const { tr, from } = planned;
  const at = c.time(from);
  const enter = Math.max(0, beatTime(next.map, next.cut.in));
  setCtl(`${next.dk}.pitch`, tr.pitch);
  if (tr.kind === "echo") {
    // The old song rings out for a bar, the new one starts with its own tempo.
    setTimeout(() => void r.cur.d.echoOut(6), Math.max(0, (at - ctx.currentTime) * 1000));
    next.d.startAt(at + (4 * 60) / c.bpm, enter);
  } else if (tr.kind === "drop") {
    next.d.startAt(c.time(from + tr.beats), enter); // hits on the "1" after the fill
  } else {
    setCtl(`${next.dk}.lo`, -24); // only one bass at a time
    next.d.startAt(at, enter);
  }
  r.mix = { tr, from, at, pitch: tr.pitch };
  r.planned = null;
  r.glide = null;
  useAuto.setState({ mixing: true, next: null });
}

const side = (dk: DeckId) => (dk === "A" ? 0 : 1);
/** Moves the crossfader from the old to the new deck, k = 0…1. */
const fade = (r: Run, k: number) => {
  const a = side(r.cur.dk);
  setCtl("xfader", a + (1 - 2 * a) * clamp(k, 0, 1));
};

function during(r: Run, c: Clock) {
  const m = r.mix;
  const n = r.next;
  if (!m || !n) return;
  const since = c.beat - m.from;
  if (m.tr.kind === "echo") {
    say(`„${r.cur.track.name}“ klingt aus, dann kommt „${n.track.name}“`);
    if (ctx.currentTime < m.at + (4 * 60) / c.bpm) {
      if (since > 1) fade(r, 0.5);
      return;
    }
    const k = (beatIndex(n.map, n.d.pos()) - n.cut.in) / 8;
    fade(r, 0.5 + k / 2);
    if (k >= 1) handOver(r);
    return;
  }
  const k = since / m.tr.beats;
  say(`Übergang: „${r.cur.track.name}“ → „${n.track.name}“`);
  // Keep both songs together to the millisecond, also when a band does not play like a machine.
  if (since > 0 && m.tr.kind === "blend") {
    const nc = deckClock(n.dk);
    if (nc) {
      const ratio = c.bpm / nc.bpm > 1.5 ? 2 : c.bpm / nc.bpm < 0.67 ? 0.5 : 1;
      const off = since - (nc.beat - n.cut.in) * ratio; // beats behind (+) or ahead (−)
      const sec = (off * 60) / c.bpm;
      const base = 1 + m.pitch / 100;
      if (Math.abs(sec) > 0.003 && Math.abs(sec) < 0.2)
        n.d.setRate(base * (1 + clamp(sec / 2, -0.012, 0.012)));
      else if (n.d.speed !== base) n.d.setRate(base);
    }
  }
  if (m.tr.kind === "drop") {
    // Old song thins out during the fill, the new one hits on the "1".
    if (k < 1) {
      setCtl(`${r.cur.dk}.lo`, -24 * clamp(k * 2, 0, 1));
      setCtl(`${r.cur.dk}.filter`, clamp(k, 0, 1) * 0.55);
      if ((1 - k) * m.tr.beats * (60 / c.bpm) < 0.06) fade(r, 1);
      return;
    }
  } else {
    fade(r, k);
    // The basses change places on the beat in the middle.
    const swap = clamp((since - m.tr.beats / 2) * 2 + 0.5, 0, 1);
    setCtl(`${n.dk}.lo`, -24 * (1 - swap));
    setCtl(`${r.cur.dk}.lo`, -24 * swap);
    if (k > 0.75) setCtl(`${r.cur.dk}.hi`, -24 * (k - 0.75) * 2);
  }
  if (k >= 1) handOver(r);
}

function handOver(r: Run) {
  const n = r.next;
  const m = r.mix;
  if (!n || !m) return;
  const old = r.cur;
  fade(r, 1);
  if (m.tr.kind !== "echo") {
    old.d.stop();
    neutral(old.dk);
  }
  n.d.applyRate();
  setCtl(`${n.dk}.vol`, 0.9);
  setCtl(`${n.dk}.lo`, 0);
  r.cur = n;
  r.next = null;
  r.mix = null;
  r.announced = false;
  r.skipTo = null;
  r.count++;
  const beat = beatIndex(n.map, n.d.pos());
  r.glide = Math.abs(m.pitch) > 0.05 ? { from: beat + 8, pitch: m.pitch } : null;
  leadWith(n.dk);
  useAuto.setState((s) => ({ index: s.index + 1, mixing: false }));
}

function tick() {
  const r = run;
  if (!r) return;
  const { cur } = r;
  const c = deckClock(cur.dk);
  if (!c) return;
  if (r.mix) {
    announce(r, c);
    // Old song already over or paused: the new one simply takes over.
    if (r.mix.tr.kind !== "echo" && !cur.d.playing) return handOver(r);
    return during(r, c);
  }
  if (r.ending) return;
  if (!cur.d.playing) return finish("Auto-Mix beendet: Deck angehalten");
  const { songs, index, energy } = useAuto.getState();
  loadNext(r);

  // Back to the song's own tempo, so slowly that nobody notices.
  if (r.glide && c.beat > r.glide.from) {
    const k = clamp((c.beat - r.glide.from) / 48, 0, 1);
    if (!r.planned) setCtl(`${cur.dk}.pitch`, r.glide.pitch * (1 - k));
    if (k >= 1) r.glide = null;
  }

  const lastBeat = cur.map.bars.length * 4;
  if (index + 1 >= songs.length) {
    // last song: ring out at the end of its part
    const left = c.time(cur.cut.out) - ctx.currentTime || 0;
    useAuto.setState({ next: Math.max(0, left) });
    say(`Letztes Lied: „${cur.track.name}“`);
    if (left < 0.1) end(r, c, energy);
    return;
  }
  if (!r.planned) {
    const from = r.skipTo ?? cur.cut.out - 32;
    useAuto.setState({ next: Math.max(0, c.time(from) - ctx.currentTime) });
    say(
      r.next
        ? `„${cur.track.name}“ läuft, danach „${r.next.track.name}“`
        : `„${cur.track.name}“ läuft, das nächste Lied wird vorbereitet`,
    );
    if (c.beat < from - 9) return;
    if (!r.next) {
      // Not ready yet: play eight more bars, or repeat the last two when the song is over.
      if (r.skipTo !== null) r.skipTo += 16;
      else if (cur.cut.out + 32 <= lastBeat) cur.cut.out += 32;
      else if (c.beat > lastBeat - 9 && !cur.d.loop) cur.d.setLoop(8);
      return;
    }
    cur.d.exitLoop();
    const tr = planTransition(info(cur, c.bpm), info(r.next, r.next.map.bpm), r.count);
    // Short changes happen at the end of the part, long ones start 8 bars before.
    let start = r.skipTo ?? (tr.kind === "blend" ? from : cur.cut.out - tr.beats);
    while (c.time(start) < ctx.currentTime + FIX) start += 4;
    r.planned = { tr, from: start };
    return;
  }
  const { from } = r.planned;
  const wait = c.time(from) - ctx.currentTime;
  useAuto.setState({ next: Math.max(0, wait) });
  announce(r, c);
  if (wait < FIX) begin(r, c);
}

function end(r: Run, c: Clock, energy: Energy) {
  r.ending = true;
  setLayers([]);
  setOnBar(() => {});
  if (energy !== "off") fxAt("impact", c.time(Math.ceil(c.beat)));
  say("Ausklang …");
  void r.cur.d.echoOut(5).then(() => {
    if (run === r) finish("Auto-Mix fertig");
  });
}

function finish(text: string) {
  const r = run;
  run = null;
  starting++;
  if (r) {
    clearInterval(r.timer);
    if (r.curve !== "soft") setXfadeCurve(r.curve);
    for (const dk of DECK_IDS) {
      decks[dk].applyRate();
      setCtl(`${dk}.lo`, 0);
    }
  }
  leadWith(null);
  setOnBar(null);
  allOff();
  useAuto.setState({ running: false, status: text, next: null, mixing: false });
  log(text);
  if (r?.recording && useStore.getState().recording) setTimeout(() => void stopRecording(), 400);
}

/** Ends the automatic; the song that is playing goes on. */
export const stopAuto = () => finish("Auto-Mix gestoppt, das Lied läuft weiter");

/** Go to the next song at the end of the current four bars. */
export function skipAuto() {
  const r = run;
  if (!r || r.mix || r.planned || r.ending) return;
  const c = deckClock(r.cur.dk);
  if (!c) return;
  const p = r.cur.map.phrase * 4;
  const to = Math.ceil((c.beat + 2 - p) / 16) * 16 + p;
  if (useAuto.getState().index + 1 < useAuto.getState().songs.length) r.skipTo = to;
  else r.cur.cut.out = to;
}
