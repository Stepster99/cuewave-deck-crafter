/** Actions — screen controls, MIDI and keyboard all go through these. */
import { Deck } from "@/audio/Deck";
import { decks } from "@/audio/decks";
import { setCueMix, setHeadphoneVolume, setMasterVolume } from "@/audio/engine";
import { echoOutDeck, phaseShift, syncPitch, xfadeGains, type XfadeCurve } from "@/audio/math";
import { libLoad, libMove } from "@/library/library";
import { useStore } from "@/store";
import { BTN_KEYS, DECK_IDS, otherDeck, setPitchLimits, type DeckId } from "./defs";
import { modes, PAD_LOOPS, toggleKill } from "./modes";

/** Echo amount the echo buttons switch to. */
const ECHO_ON = 0.5;
const ctlNow = (id: string) => useStore.getState().ctl[id] ?? 0;
export const echoOn = (dk: DeckId) => ctlNow(`${dk}.echo`) > 0.01;

/** Axis actions get the value; button actions get 1 (down) or 0 (up). */
type Action = (v: number) => void;

let xfPos = 0.5;
let echoOutBusy = false;
let glide: ReturnType<typeof setInterval> | undefined;
let gliding = false;
export const echoOutRunning = () => echoOutBusy;

async function echoOut() {
  if (echoOutBusy) return;
  const out = echoOutDeck({ A: decks.A.playing, B: decks.B.playing }, xfPos);
  if (!out) return;
  const into = otherDeck(out);
  echoOutBusy = true;
  useStore.setState({ echoOut: true });
  if (!decks[into].playing) decks[into].start();
  // Glide the crossfader over to the other deck in about 16 beats.
  const from = xfPos,
    to = into === "B" ? 1 : 0;
  const ms = Math.min(15000, Math.max(4000, decks[out].beatLen() * 16000));
  const t0 = performance.now();
  clearInterval(glide);
  glide = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    gliding = true;
    setCtl("xfader", from + (to - from) * k);
    gliding = false;
    if (k >= 1) clearInterval(glide);
  }, 20);
  try {
    await decks[out].echoOut(ms / 1000);
  } finally {
    echoOutBusy = false;
    useStore.setState({ echoOut: false });
  }
}
/** Range of both pitch faders; the current tempo stays unless it lies outside. */
export function setPitchRange(pct: number) {
  setPitchLimits(pct);
  localStorage.setItem("webdj-pitch-range", String(pct));
  useStore.setState({ pitchRange: pct });
  for (const dk of DECK_IDS)
    setCtl(`${dk}.pitch`, Math.max(-pct, Math.min(pct, ctlNow(`${dk}.pitch`))));
}
export function setQuantize(on: boolean) {
  Deck.quantize = on;
  localStorage.setItem("webdj-quantize", on ? "on" : "off");
  useStore.setState({ quantize: on });
}
export function setLevel(on: boolean) {
  Deck.level = on;
  localStorage.setItem("webdj-level", on ? "on" : "off");
  useStore.setState({ level: on });
  for (const dk of DECK_IDS) decks[dk].applyGain(0.1);
}
export function setXfadeCurve(c: XfadeCurve) {
  localStorage.setItem("webdj-xfcurve", c);
  useStore.setState({ xfCurve: c });
  applyXfade(xfPos);
}
function applyXfade(v: number) {
  xfPos = v;
  const g = xfadeGains(v, useStore.getState().xfCurve);
  decks.A.setCrossfadeGain(g.a);
  decks.B.setCrossfadeGain(g.b);
}

const AXES = ["vol", "gain", "hi", "mid", "lo", "echo", "pitch", "filter", "jog"] as const;

const axis =
  (dk: DeckId, k: (typeof AXES)[number]): Action =>
  (v) => {
    const d = decks[dk];
    switch (k) {
      case "vol":
        d.setVolume(v);
        break;
      case "gain":
        d.setGain(v);
        break;
      case "hi":
      case "mid":
      case "lo":
        d.setEq(k, v);
        break;
      case "echo":
        d.setEcho(v);
        break;
      case "pitch":
        d.setPitch(v);
        break;
      case "filter":
        d.setFilter(v);
        break;
      case "jog":
        d.jogV = v;
        break;
    }
  };

const button =
  (dk: DeckId, k: (typeof BTN_KEYS)[number]): Action =>
  (v) => {
    const d = decks[dk];
    const m = modes[dk];
    const down = v > 0;
    if (k === "cue") {
      d.cue(down);
      return;
    }
    if (k === "jogTouch") {
      m.touch = down;
      d.scratch = m.vinyl && down;
      return;
    }
    if (!down) return;
    switch (k) {
      case "play":
        d.toggle();
        break;
      case "sync": {
        const o = decks[otherDeck(dk)];
        if (!d.bpm || !o.bpm) return;
        setCtl(`${dk}.pitch`, syncPitch(d.bpm, o.bpm * o.rate, useStore.getState().pitchRange)); // tempo
        if (o.playing && d.playing)
          // beat phase
          d.seek(d.pos() + phaseShift(d.pos(), d.beatLen(), o.pos(), o.beatLen(), d.grid, o.grid));
        break;
      }
      case "keylock":
        d.setKeylock(!d.keylock);
        break;
      case "pfl":
        d.setPfl(!d.pfl);
        break;
      case "nudgeP":
        d.nudge(1);
        break;
      case "nudgeM":
        d.nudge(-1);
        break;
      case "hcdel":
        d.hcDel = true;
        break;
      case "loop1":
        d.setLoop(1);
        break;
      case "loop4":
        d.setLoop(4);
        break;
      case "loop8":
        d.setLoop(8);
        break;
      case "loopoff":
        d.exitLoop();
        break;
      case "load":
        libLoad(dk);
        break;
      case "echoToggle":
        setCtl(`${dk}.echo`, echoOn(dk) ? 0 : ECHO_ON);
        break;
      case "vinyl":
        m.vinyl = !m.vinyl;
        d.scratch = m.vinyl && m.touch;
        break;
      case "padMode":
        m.padMode = m.padMode === "hotcue" ? "loops" : "hotcue";
        break;
      case "acapella":
      case "instru": {
        const r = toggleKill(m.kill, k, { lo: ctlNow(`${dk}.lo`), mid: ctlNow(`${dk}.mid`) });
        m.kill = r.kill;
        setCtl(`${dk}.lo`, r.lo);
        setCtl(`${dk}.mid`, r.mid);
        break;
      }
      case "stutter": // back to the cue point and keep playing
        d.seek(d.cuePt);
        d.start();
        break;
      case "toStart":
        d.seek(0);
        break;
      default: {
        const n = Number(k.slice(-1)) - 1;
        if (k.startsWith("hcdel")) {
          d.hot[n] = null;
          d.onCues?.();
        } else if (k.startsWith("pad"))
          // pad mode kept by the app: HOT CUE or LOOPS
          actions[`${dk}.${m.padMode === "hotcue" ? `hc${n + 1}` : (PAD_LOOPS[n] ?? "loopoff")}`]?.(
            1,
          );
        else d.hotcue(n);
      }
    }
  };

export const actions: Record<string, Action> = {
  xfader: (v) => {
    if (!gliding) clearInterval(glide); // you took over the crossfader
    applyXfade(v);
  },
  master: setMasterVolume,
  hpvol: setHeadphoneVolume,
  cuemix: setCueMix,
  "lib.up": (d) => {
    if (d > 0) libMove(-1);
  },
  "lib.down": (d) => {
    if (d > 0) libMove(1);
  },
  "lib.scroll": (v) => libMove(v), // relative encoder
  fadefx: (v) => {
    // Echo-Out: current deck rings out with echo, crossfader moves to the other deck
    if (v > 0) void echoOut();
  },
  filterlow: (v) => {
    // the controller's filter knob drives EQ low instead (see midi.ts)
    if (v <= 0) return;
    modes.filterLow = !modes.filterLow;
    for (const dk of DECK_IDS) setCtl(modes.filterLow ? `${dk}.filter` : `${dk}.lo`, 0);
  },
  vinyl: (v) => {
    // scratch mode for both platters
    if (v <= 0) return;
    const on = !(modes.A.vinyl && modes.B.vinyl);
    for (const dk of DECK_IDS) {
      modes[dk].vinyl = on;
      decks[dk].scratch = on && modes[dk].touch;
    }
  },
};
for (const dk of DECK_IDS) {
  for (const k of AXES) actions[`${dk}.${k}`] = axis(dk, k);
  for (const k of BTN_KEYS) actions[`${dk}.${k}`] = button(dk, k);
}

/** Set an axis: updates the on-screen control and the audio engine. */
export function setCtl(id: string, v: number) {
  useStore.setState((s) => ({ ctl: { ...s.ctl, [id]: v } }));
  actions[id]?.(v);
}

/** Press (down = true) or release a button. */
export const press = (id: string, down: boolean) => actions[id]?.(down ? 1 : 0);

applyXfade(0.5);
Deck.quantize = useStore.getState().quantize;
Deck.level = useStore.getState().level;
