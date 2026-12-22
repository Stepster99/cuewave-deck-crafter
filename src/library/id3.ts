/** Size of the ID3 tag (often a large cover picture) in front of the music. */
export function id3Size(h: Uint8Array) {
  if (h.length < 10 || h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return 0;
  return 10 + (((h[6] ?? 0) << 21) | ((h[7] ?? 0) << 14) | ((h[8] ?? 0) << 7) | (h[9] ?? 0));
}
