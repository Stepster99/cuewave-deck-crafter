import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { readTrack } = require("../../electron/tracks.cjs") as {
  readTrack: (f: unknown) => Promise<Uint8Array | null>;
};

describe("desktop: tracks are read from their place on the PC", () => {
  it("reads audio files by absolute path and refuses everything else", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "webdj-lib-"));
    const song = path.join(dir, "Song.mp3");
    fs.writeFileSync(song, Buffer.from([1, 2, 3]));
    fs.writeFileSync(path.join(dir, "secret.txt"), "x");
    expect([...((await readTrack(song)) ?? [])]).toEqual([1, 2, 3]);
    expect(await readTrack(path.join(dir, "secret.txt"))).toBeNull(); // not audio
    expect(await readTrack("Song.mp3")).toBeNull(); // relative
    expect(await readTrack(path.join(dir, "gone.mp3"))).toBeNull(); // moved / deleted
    fs.mkdirSync(path.join(dir, "folder.mp3"));
    expect(await readTrack(path.join(dir, "folder.mp3"))).toBeNull(); // directory
    expect(await readTrack(42)).toBeNull();
    fs.rmSync(dir, { recursive: true });
  });
});
