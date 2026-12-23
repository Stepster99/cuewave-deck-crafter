/**
 * Records the master bus as WAV (16 bit) or MP3 (320 kbit/s).
 * Desktop app: the encoded bytes go to disk about once a second (Musik/WebDJ Aufnahmen), so a
 * crash loses at most the last second. Browser: kept in memory and downloaded on stop.
 */
import { Mp3Encoder } from "@breezystack/lamejs";
import { desktopApi } from "@/desktop/bridge";
import { log, useStore } from "@/store";
import { ctx, master, resume } from "./engine";
import { interleave16, toInt16, wavHeader } from "./wav";

export type RecFormat = "wav" | "mp3";

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.l = []; this.r = []; this.on = true;
    this.port.onmessage = (e) => { if (e.data === "stop") { this.flush(); this.on = false; } }; }
  flush() { if (!this.n) return; const l = new Float32Array(this.n), r = new Float32Array(this.n); let o = 0;
    for (let i = 0; i < this.l.length; i++) { l.set(this.l[i], o); r.set(this.r[i], o); o += this.l[i].length; }
    this.port.postMessage({ l, r }, [l.buffer, r.buffer]); this.n = 0; this.l = []; this.r = []; }
  process(inputs) { const i = inputs[0]; if (!this.on) return false;
    if (i && i.length) { const a = i[0], b = i[1] || i[0]; this.l.push(a.slice()); this.r.push(b.slice()); this.n += a.length;
      if (this.n >= 16384) this.flush(); }
    return true; }
}
registerProcessor("webdj-tap", Tap);`;

let loaded: Promise<void> | null = null;
const loadWorklet = () =>
  (loaded ??= ctx.audioWorklet.addModule(
    URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })),
  ));

interface Session {
  node: AudioWorkletNode;
  sink: GainNode;
  format: RecFormat;
  mp3: Mp3Encoder | null;
  pending: Uint8Array[];
  memory: Uint8Array[]; // browser only
  diskId: number | null;
  file: string | null;
  name: string;
  timer: ReturnType<typeof setInterval>;
  writing: Promise<unknown>;
}

let s: Session | null = null;

const savedFormat = (): RecFormat =>
  localStorage.getItem("webdj-rec-format") === "mp3" ? "mp3" : "wav";
export const recFormat = savedFormat;
export function setRecFormat(f: RecFormat) {
  localStorage.setItem("webdj-rec-format", f);
  useStore.setState({ recFormat: f });
}

/** Local date and time for file names: 2026-12-23T07-54-21. */
export function localStamp(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${day}T${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Sends what has been encoded so far to disk (desktop) or memory (browser). */
function drain(cur: Session) {
  if (!cur.pending.length) return;
  const chunk = concat(cur.pending);
  cur.pending = [];
  const api = desktopApi();
  if (cur.diskId != null && api?.recWrite) {
    const id = cur.diskId;
    cur.writing = cur.writing
      .then(() => api.recWrite!(id, chunk))
      .catch(() => log("Aufnahme: Schreibfehler"));
  } else cur.memory.push(chunk);
}

export async function startRecording() {
  if (s) return;
  resume();
  try {
    await loadWorklet();
  } catch {
    log("Aufnahme wird von diesem Browser nicht unterstützt");
    return;
  }
  const format = savedFormat();
  const name = "mix-" + localStamp(new Date());
  const api = desktopApi();
  let diskId: number | null = null;
  let file: string | null = null;
  if (api?.recOpen) {
    try {
      const r = await api.recOpen(
        format,
        name,
        format === "wav" ? wavHeader(ctx.sampleRate, 2, 0) : null,
      );
      if (r) {
        diskId = r.id;
        file = r.file;
      }
    } catch {
      log("Aufnahme: Ordner nicht beschreibbar – speichere am Ende als Download");
    }
  }
  const node = new AudioWorkletNode(ctx, "webdj-tap", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
  });
  const sink = ctx.createGain();
  sink.gain.value = 0; // keeps the tap running without adding sound
  master.connect(node);
  node.connect(sink).connect(ctx.destination);
  const cur: Session = {
    node,
    sink,
    format,
    name,
    diskId,
    file,
    mp3: format === "mp3" ? new Mp3Encoder(2, ctx.sampleRate, 320) : null,
    pending: [],
    memory: diskId == null && format === "wav" ? [wavHeader(ctx.sampleRate, 2, 0)] : [],
    timer: setInterval(() => drain(cur), 1000),
    writing: Promise.resolve(),
  };
  node.port.onmessage = (e: MessageEvent<{ l: Float32Array; r: Float32Array }>) => {
    const l = toInt16(e.data.l);
    const r = toInt16(e.data.r);
    if (cur.mp3) {
      const out = cur.mp3.encodeBuffer(l, r);
      if (out.length) cur.pending.push(new Uint8Array(out));
    } else cur.pending.push(interleave16(l, r));
  };
  s = cur;
  useStore.setState({ recording: true, recStart: Date.now(), lastRecording: null });
  log(`Aufnahme läuft (${format.toUpperCase()}) …`);
}

export async function stopRecording() {
  const cur = s;
  if (!cur) return;
  s = null;
  cur.node.port.postMessage("stop");
  await new Promise((r) => setTimeout(r, 150)); // last block from the worklet
  master.disconnect(cur.node);
  cur.node.disconnect();
  cur.sink.disconnect();
  clearInterval(cur.timer);
  if (cur.mp3) {
    const tail = cur.mp3.flush();
    if (tail.length) cur.pending.push(new Uint8Array(tail));
  }
  drain(cur);
  useStore.setState({ recording: false, recStart: null });
  const api = desktopApi();
  if (cur.diskId != null && api?.recClose) {
    await cur.writing;
    const file = await api.recClose(cur.diskId);
    useStore.setState({ lastRecording: file });
    log("Aufnahme gespeichert: " + (file ?? cur.file));
    return;
  }
  const data = concat(cur.memory);
  if (cur.format === "wav") data.set(wavHeader(ctx.sampleRate, 2, data.length - 44), 0);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data as BlobPart], { type: cur.format === "wav" ? "audio/wav" : "audio/mpeg" }),
  );
  a.download = `${cur.name}.${cur.format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  log("Aufnahme gespeichert: " + a.download);
}

export function toggleRecording() {
  void (s ? stopRecording() : startRecording());
}

export function revealLastRecording() {
  const f = useStore.getState().lastRecording;
  if (f) void desktopApi()?.recReveal?.(f);
}
