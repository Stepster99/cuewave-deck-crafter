import { computePeaks, detectBeatOffset, detectBPM, type AnalysisRequest, type AnalysisResult } from "./analysis";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage: (msg: AnalysisResult, transfer: Transferable[]) => void;
};

scope.onmessage = (e) => {
  const { id, data, sampleRate, duration } = e.data;
  const peaks = computePeaks(data);
  const bpm = detectBPM(data, sampleRate, duration);
  const grid = detectBeatOffset(data, sampleRate, duration, bpm);
  scope.postMessage({ id, bpm, grid, peaks }, [peaks.buffer]);
};
