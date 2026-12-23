import {
  computePeaks,
  detailCount,
  detectBeatOffset,
  detectBPM,
  type AnalysisRequest,
  type AnalysisResult,
} from "./analysis";
import { detectKey } from "./key";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage: (msg: AnalysisResult, transfer: Transferable[]) => void;
};

scope.onmessage = (e) => {
  const { id, data, sampleRate, duration } = e.data;
  const peaks = computePeaks(data);
  const bpm = detectBPM(data, sampleRate, duration);
  const grid = detectBeatOffset(data, sampleRate, duration, bpm);
  const detail = computePeaks(data, detailCount(duration));
  scope.postMessage({ id, bpm, key: detectKey(data, sampleRate), grid, peaks, detail }, [
    peaks.buffer,
    detail.buffer,
  ]);
};
