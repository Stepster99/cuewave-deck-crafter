/**
 * Replaces values that are not numbers (NaN, ±Infinity) by silence and returns how many there were.
 * One such sample is enough to break every filter it runs through for good.
 */
export function cleanSamples(d: Float32Array): number {
  let n = 0;
  for (let i = 0; i < d.length; i++)
    if (!Number.isFinite(d[i])) {
      d[i] = 0;
      n++;
    }
  return n;
}
export function cleanBuffer(b: AudioBuffer): number {
  let n = 0;
  for (let c = 0; c < b.numberOfChannels; c++) n += cleanSamples(b.getChannelData(c));
  return n;
}
/** Quick look at a short piece of signal: true = broken. */
export const isBroken = (d: Float32Array) => d.some((v) => !Number.isFinite(v));
