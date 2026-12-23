/** Makes the exact beat map of a deck's track and switches the deck to its exact clock. */
import { ctx } from "@/audio/engine";
import { decks } from "@/audio/decks";
import type { DeckId } from "@/controls/defs";
import { saveBeats } from "@/library/library";
import { useStore } from "@/store";
import { buildBeatMap, type BeatMap } from "./beatmap";
import type { BeatMapReply, BeatMapRequest } from "./beatmap.worker";

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (m: BeatMap) => void; err: (e: Error) => void }>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./beatmap.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<BeatMapReply>) => {
      waiting.get(e.data.id)?.ok(e.data.map);
      waiting.delete(e.data.id);
    };
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.err(new Error(e.message));
      waiting.clear();
      worker = null;
    };
  }
  return worker;
}

/** Both channels together, at half the sample rate: plenty for beats and four times faster. */
function mono(buf: AudioBuffer) {
  const l = buf.getChannelData(0);
  const r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  const d = new Float32Array(l.length >> 1);
  for (let i = 0; i < d.length; i++) {
    const j = i * 2;
    d[i] = (l[j]! + l[j + 1]! + r[j]! + r[j + 1]!) / 4;
  }
  return d;
}

export async function mapBuffer(buf: AudioBuffer, bpm: number, one?: number): Promise<BeatMap> {
  const data = mono(buf);
  const sampleRate = buf.sampleRate / 2;
  try {
    const w = getWorker();
    return await new Promise<BeatMap>((ok, err) => {
      const id = ++seq;
      waiting.set(id, { ok, err });
      const req: BeatMapRequest = {
        id,
        data,
        sampleRate,
        bpm,
        ...(one === undefined ? {} : { one }),
      };
      w.postMessage(req, [data.buffer]);
    });
  } catch {
    return buildBeatMap(mono(buf), sampleRate, bpm, one);
  }
}

const running = new Map<DeckId, { url: number | null; title: string; job: Promise<BeatMap> }>();

/** Resolves with the map once the deck's track is decoded and measured. */
export function prepareDeck(dk: DeckId): Promise<BeatMap> {
  const d = decks[dk];
  d.setPrecise(true);
  if (d.map) return Promise.resolve(d.map);
  const cur = running.get(dk);
  if (cur && cur.url === d.trackId && cur.title === d.title) return cur.job;
  const id = d.trackId;
  const title = d.title;
  const same = () => d.trackId === id && d.title === title;
  const job = (async () => {
    const buf = await d.decode();
    // A track nobody has analysed yet: its first analysis is running, wait for the tempo.
    for (let i = 0; !d.bpm && same() && i < 600; i++) await new Promise((r) => setTimeout(r, 100));
    if (!same()) throw new Error("Anderer Track geladen");
    if (!d.bpm) throw new Error("Kein Tempo gefunden");
    const t = useStore.getState().tracks.find((x) => x.id === id);
    const map = await mapBuffer(buf, d.bpm, t?.one ? d.grid : undefined);
    if (!same()) throw new Error("Anderer Track geladen");
    d.setMap(map);
    void saveBeats(dk);
    return map;
  })();
  running.set(dk, { url: id, title, job });
  const clear = () => {
    if (running.get(dk)?.job === job) running.delete(dk);
  };
  job.then(clear, () => {
    clear();
    if (same()) d.mapFailed = true;
  });
  return job;
}

export const audioTime = () => ctx.currentTime;
