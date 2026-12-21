import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { interleave16, recTime, toInt16, wavHeader } from "@/audio/wav";

const require = createRequire(import.meta.url);

describe("recording", () => {
  it("writes a valid WAV header", () => {
    const h = new DataView(wavHeader(48000, 2, 1000).buffer);
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(h.buffer, o, 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(h.getUint32(4, true)).toBe(1036);
    expect(h.getUint16(22, true)).toBe(2);
    expect(h.getUint32(24, true)).toBe(48000);
    expect(h.getUint32(28, true)).toBe(192000);
    expect(h.getUint32(40, true)).toBe(1000);
  });

  it("converts and interleaves samples", () => {
    const l = toInt16(new Float32Array([1, -1, 2]));
    expect([...l]).toEqual([32767, -32768, 32767]);
    const b = interleave16(Int16Array.from([1, 2]), Int16Array.from([3, 4]));
    expect([...new Int16Array(b.buffer)]).toEqual([1, 3, 2, 4]);
    expect(recTime(754_000)).toBe("12:34");
    expect(recTime(3_723_000)).toBe("1:02:03");
  });

  it("desktop: streams to disk and patches the WAV header on close", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "webdj-rec-"));
    const app = { getPath: () => dir };
    const rec = require("../../electron/recorder.cjs");
    const { id, file } = rec.open(app, "wav", "mix-test", wavHeader(44100, 2, 0));
    expect(file).toBe(path.join(dir, "WebDJ Aufnahmen", "mix-test.wav"));
    rec.write(id, new Uint8Array(400));
    rec.write(id, new Uint8Array(600));
    expect(rec.close(id)).toBe(file);
    const buf = fs.readFileSync(file);
    expect(buf.length).toBe(1044);
    expect(buf.readUInt32LE(40)).toBe(1000);
    expect(buf.readUInt32LE(4)).toBe(1036);
    expect(() => rec.open(app, "exe", "x", null)).toThrow();
    fs.rmSync(dir, { recursive: true });
  });
});
