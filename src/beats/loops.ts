/** Length in beats and tempo of a loop: it holds 4, 8, 16 … beats, the detected tempo decides. */
export function loopBeats(duration: number, detected: number) {
  let best = { beats: 0, bpm: 0, off: Infinity };
  for (const beats of [4, 8, 16, 32, 64]) {
    const bpm = (beats * 60) / duration;
    if (bpm < 65 || bpm > 185) continue;
    const off = Math.min(
      ...[1, 2, 0.5].map((m) => Math.abs((bpm * m) / detected - 1) + (m === 1 ? 0 : 0.003)),
    );
    if (off < best.off - 0.002) best = { beats, bpm, off };
  }
  return best;
}
