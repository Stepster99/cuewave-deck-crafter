/** Actions — screen controls, MIDI and keyboard all go through these. */
import { decks } from "@/audio/decks";
import { setCueMix, setHeadphoneVolume, setMasterVolume } from "@/audio/engine";
import { phaseShift, syncPitch, xfadeGains } from "@/audio/math";
import { libLoad, libMove } from "@/library/library";
import { useStore } from "@/store";
import { BTN_KEYS, DECK_IDS, otherDeck, type DeckId } from "./defs";

/** Axis actions get the value; button actions get 1 (down) or 0 (up). */
type Action = (v: number) => void;

function applyXfade(v: number) {
  const g = xfadeGains(v);
  decks.A.setCrossfadeGain(g.a);
  decks.B.setCrossfadeGain(g.b);
}

const AXES = ["vol", "gain", "hi", "mid", "lo", "echo", "pitch", "filter", "jog"] as const;

const axis = (dk: DeckId, k: (typeof AXES)[number]): Action => (v) => {
  const d = decks[dk];
  switch (k) {
    case "vol": d.setVolume(v); break;
    case "gain": d.setGain(v); break;
    case "hi": case "mid": case "lo": d.setEq(k, v); break;
    case "echo": d.setEcho(v); break;
    case "pitch": d.setPitch(v); break;
    case "filter": d.setFilter(v); break;
    case "jog": d.jogV = v; break;
  }
};

const button = (dk: DeckId, k: (typeof BTN_KEYS)[number]): Action => (v) => {
  const d = decks[dk];
  const down = v > 0;
  if (k === "cue") {
    d.cue(down);
    return;
  }
  if (!down) return;
  switch (k) {
    case "play": d.toggle(); break;
    case "sync": {
      const o = decks[otherDeck(dk)];
      if (!d.bpm || !o.bpm) return;
      setCtl(`${dk}.pitch`, syncPitch(d.bpm, o.bpm * o.rate)); // tempo
      if (o.playing && d.playing) // beat phase
        d.seek(d.pos() + phaseShift(d.pos(), d.beatLen(), o.pos(), o.beatLen()));
      break;
    }
    case "keylock": d.setKeylock(!d.keylock); break;
    case "pfl": d.setPfl(!d.pfl); break;
    case "nudgeP": d.nudge(1); break;
    case "nudgeM": d.nudge(-1); break;
    case "hcdel": d.hcDel = true; break;
    case "loop1": d.setLoop(1); break;
    case "loop4": d.setLoop(4); break;
    case "loop8": d.setLoop(8); break;
    case "loopoff": d.loop = null; break;
    case "load": libLoad(dk); break;
    default: d.hotcue(Number(k[2]) - 1);
  }
};

export const actions: Record<string, Action> = {
  xfader: applyXfade,
  master: setMasterVolume,
  hpvol: setHeadphoneVolume,
  cuemix: setCueMix,
  "lib.up": (d) => { if (d > 0) libMove(-1); },
  "lib.down": (d) => { if (d > 0) libMove(1); },
  "lib.scroll": (v) => libMove(v), // relative encoder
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
