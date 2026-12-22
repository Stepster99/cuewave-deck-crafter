/**
 * Global audio engine (browser only — never import from server-rendered code).
 *
 *   Decks -> Master-Bus -> Master-Ausgang (Soundkarte 1)
 *   Decks (PFL, pre-fader) -> Cue-Bus ─┐
 *   Master-Bus ────────────────────────┴-> Kopfhörer-Mix -> Kopfhörer-Ausgang
 */
import { cueMixGains } from "./math";

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
type SinkElement = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

const AC: typeof AudioContext =
  window.AudioContext ??
  (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

export const ctx: SinkContext = new AC({ latencyHint: "interactive" });

export const master = ctx.createGain();
master.gain.value = 0.8;
master.connect(ctx.destination);

/** Recording target (master signal). */
export const recDest = ctx.createMediaStreamDestination();
master.connect(recDest);

/** Pre-fader listen bus. */
export const cueBus = ctx.createGain();

const hpCue = ctx.createGain();
const hpMst = ctx.createGain();
const hpVol = ctx.createGain();
hpCue.gain.value = 1;
hpMst.gain.value = 0;
hpVol.gain.value = 0.8;
const hpDest = ctx.createMediaStreamDestination();
cueBus.connect(hpCue).connect(hpVol);
master.connect(hpMst).connect(hpVol);
hpVol.connect(hpDest);

/** Second audio element that carries the headphone mix to its own output device. */
const hpEl: SinkElement = new Audio();
hpEl.srcObject = hpDest.stream;
hpEl.muted = true; // only active once a headphone device is chosen

export const hasSinkId = typeof ctx.setSinkId === "function";
export const hasMidi = "requestMIDIAccess" in navigator;

export const setMasterVolume = (v: number) => {
  master.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
};
export const setHeadphoneVolume = (v: number) => {
  hpVol.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
};
export const setCueMix = (v: number) => {
  const g = cueMixGains(v);
  hpCue.gain.setTargetAtTime(g.cue, ctx.currentTime, 0.01);
  hpMst.gain.setTargetAtTime(g.master, ctx.currentTime, 0.01);
};

export async function setMasterSink(id: string) {
  if (!ctx.setSinkId) throw new Error("Ausgabewahl braucht Chrome/Edge ab Version 110");
  await ctx.setSinkId(id);
}

/** id = null switches the headphone output off. */
export async function setHeadphoneSink(id: string | null) {
  if (!id) {
    hpEl.muted = true;
    hpEl.pause();
    return;
  }
  if (!hpEl.setSinkId) throw new Error("Ausgabewahl braucht Chrome/Edge");
  await hpEl.setSinkId(id);
  hpEl.muted = false;
  await hpEl.play();
}

export const resume = () => {
  void ctx.resume();
};
