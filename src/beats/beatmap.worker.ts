import { buildBeatMap, type BeatMap } from "./beatmap";

export interface BeatMapRequest {
  id: number;
  data: Float32Array;
  sampleRate: number;
  bpm: number;
  one?: number;
}
export interface BeatMapReply {
  id: number;
  map: BeatMap;
}
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<BeatMapRequest>) => void) | null;
  postMessage: (msg: BeatMapReply) => void;
};
scope.onmessage = (e) => {
  const { id, data, sampleRate, bpm, one } = e.data;
  scope.postMessage({ id, map: buildBeatMap(data, sampleRate, bpm, one) });
};
