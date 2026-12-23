import { describe, expect, it } from "vitest";
import { cleanSamples, isBroken } from "@/audio/clean";

describe("broken samples", () => {
  it("are found and replaced by silence, everything else stays", () => {
    const d = new Float32Array([0.5, NaN, -1.5, Infinity, -Infinity, 0]);
    expect(isBroken(d)).toBe(true);
    expect(cleanSamples(d)).toBe(3);
    expect([...d]).toEqual([0.5, 0, -1.5, 0, 0, 0]);
    expect(isBroken(d)).toBe(false);
  });
});
