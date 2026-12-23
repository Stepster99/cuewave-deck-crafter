/**
 * Global audio engine (browser only — never import from server-rendered code).
 *
 *   Decks -> Master-Bus -> Master-Ausgang (Soundkarte 1)
 *   Decks (PFL, pre-fader) -> Cue-Bus ─┐
 *   Master-Bus ────────────────────────┴-> Kopfhörer-Mix -> Kopfhörer-Ausgang
 */
import { isBroken } from "./clean";
import { cueMixGains } from "./math";

type SinkContext = AudioContext & {
  setSinkId?: (id: string | { type: "none" }) => Promise<void>;
};
type SinkElement = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

const AC: typeof AudioContext =
  window.AudioContext ??
  (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

export type BufferSize = "interactive" | "balanced" | "playback";
const savedBuffer = (): BufferSize => {
  const v = typeof localStorage !== "undefined" ? localStorage.getItem("webdj-buffer") : null;
  return v === "interactive" || v === "playback" ? v : "balanced";
};
/**
 * Audio buffer size. "interactive" (smallest) drops out on many Windows sound cards and
 * USB/wireless devices; "balanced" is the safe default, "playback" the most robust.
 */
export const bufferSize: BufferSize = savedBuffer();
export function setBufferSize(v: BufferSize) {
  localStorage.setItem("webdj-buffer", v);
  location.reload(); // the audio context can only be created with a buffer size
}

export const ctx: SinkContext = new AC({ latencyHint: bufferSize });

/** Latency in ms and – where the browser reports it – how often the sound card ran dry. */
export function audioStats() {
  const c = ctx as SinkContext & {
    outputLatency?: number;
    playbackStats?: { underrunEvents?: number; fallbackFramesEvents?: number };
    playoutStats?: { fallbackFramesEvents?: number; underrunEvents?: number };
  };
  const st = c.playbackStats ?? c.playoutStats;
  const drops = st ? (st.underrunEvents ?? st.fallbackFramesEvents ?? null) : null;
  return {
    latency: Math.round(((ctx.baseLatency || 0) + (c.outputLatency || 0)) * 1000),
    drops,
    rate: ctx.sampleRate,
  };
}

export const master = ctx.createGain();
master.gain.value = 0.8;
/**
 * Wireless headphones play late. Holding the speakers back by the same time lines both up again
 * for beat matching. Recording and headphones branch off before this delay.
 */
const speakerDelay = ctx.createDelay(0.5);
/**
 * Safety limiter behind the master: two songs plus beats may add up to more than full scale.
 * Below −1 dB it changes nothing; the gain takes back the node's built-in make-up gain.
 */
const newLimiter = () =>
  new DynamicsCompressorNode(ctx, {
    threshold: -1,
    knee: 0,
    ratio: 20,
    attack: 0.001,
    release: 0.08,
  });
let limiter = newLimiter();
/** The finished signal: speakers, recording and the headphones' master part. */
export const out = ctx.createGain();
out.gain.value = 10 ** (-0.57 / 20);
master.connect(limiter).connect(out);
out.connect(speakerDelay).connect(ctx.destination);
export function rebuildLimiter() {
  master.disconnect(limiter);
  limiter.disconnect();
  limiter = newLimiter();
  master.connect(limiter).connect(out);
}
const outAn = new AnalyserNode(ctx, { fftSize: 256 });
const outBuf = new Float32Array(256);
out.connect(outAn);
/** True while the output carries values that are no sound at all (total silence). */
export function outBroken() {
  outAn.getFloatTimeDomainData(outBuf);
  return isBroken(outBuf);
}
export const MAX_SPEAKER_DELAY = 400;
export function setSpeakerDelay(ms: number) {
  speakerDelay.delayTime.setTargetAtTime(ms / 1000, ctx.currentTime, 0.02);
  localStorage.setItem("webdj-speaker-delay", String(ms));
}
export const savedSpeakerDelay = () =>
  Math.max(
    0,
    Math.min(MAX_SPEAKER_DELAY, Number(localStorage.getItem("webdj-speaker-delay")) || 0),
  );
speakerDelay.delayTime.value = savedSpeakerDelay() / 1000;

/** Recording target (master signal). */
export const recDest = ctx.createMediaStreamDestination();
out.connect(recDest);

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
out.connect(hpMst).connect(hpVol);
hpVol.connect(hpDest);

/** Second audio element that carries the headphone mix to its own output device. */
const hpEl: SinkElement = new Audio();
hpEl.srcObject = hpDest.stream;
hpEl.muted = true; // only active once a headphone device is chosen

/** Test clicks on speakers and headphones at once, to set the delay by ear. Returns the stop function. */
export function startClickTest() {
  void ctx.resume();
  const click = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
  const d = click.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.5 * Math.sin(i * 0.15) * Math.exp(-i / 250);
  const loop = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); // one click a second
  loop.copyToChannel(d, 0);
  const src = ctx.createBufferSource();
  src.buffer = loop;
  src.loop = true;
  src.connect(speakerDelay);
  src.connect(hpVol);
  src.start();
  return () => {
    src.stop();
    src.disconnect();
  };
}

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

let masterSink = "";
export async function setMasterSink(id: string) {
  if (!ctx.setSinkId) throw new Error("Ausgabewahl braucht Chrome/Edge ab Version 110");
  await ctx.setSinkId(id);
  parked = false;
  masterSink = id;
}
/** The context runs without any sound card because switching back failed. */
let parked = false;
export const outputParked = () => parked;
const hasOutput = async () =>
  (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === "audiooutput");
/** Close and open the sound card again; the headphones, too. */
export async function reopenOutput() {
  // Choosing the same device again does nothing, so the way leads through "no device" – but
  // only while there is one to come back to.
  if (ctx.setSinkId && (parked || (await hasOutput()))) {
    if (!parked) await ctx.setSinkId({ type: "none" });
    parked = true;
    // The chosen device may be gone: rather the standard device than no sound.
    await ctx.setSinkId(masterSink).catch(() => ctx.setSinkId!(""));
    parked = false;
  }
  await ctx.resume();
  if (!hpEl.muted) {
    hpEl.pause();
    await hpEl.play().catch(() => {});
  }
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
