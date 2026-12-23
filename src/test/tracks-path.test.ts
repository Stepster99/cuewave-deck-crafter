import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { readTrack, trackUrl, trackFile } = require("../../electron/tracks.cjs") as {
  readTrack: (f: unknown) => Promise<Uint8Array | null>;
  trackUrl: (f: unknown) => Promise<string | null>;
  trackFile: (p: string) => string | null | undefined;
};
const { createStaticServer } = require("../../electron/static-server.cjs") as {
  createStaticServer: (
    root: string,
    host: string,
    trackFile: (p: string) => string | null | undefined,
  ) => http.Server;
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

  it("streams tracks in pieces, only to the app and only by their address", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "webdj-stream-"));
    fs.writeFileSync(path.join(dir, "index.html"), "shell");
    const song = path.join(dir, "Süßer Song #1.mp3");
    fs.writeFileSync(song, "0123456789");
    // the port is only known after listening, so a first server finds a free one
    const probe = http.createServer().listen(0, "127.0.0.1");
    await new Promise((ok) => probe.once("listening", ok));
    const { port } = probe.address() as AddressInfo;
    await new Promise((ok) => probe.close(ok));
    const server = createStaticServer(dir, `127.0.0.1:${port}`, trackFile).listen(
      port,
      "127.0.0.1",
    );
    await new Promise((ok) => server.once("listening", ok));
    const get = (p: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; type: string; body: string }>((ok, err) =>
        http
          .get({ host: "127.0.0.1", port, path: p, headers }, (r) => {
            let body = "";
            r.on("data", (c) => (body += c));
            r.on("end", () =>
              ok({ status: r.statusCode ?? 0, type: r.headers["content-type"] ?? "", body }),
            );
          })
          .on("error", err),
      );
    const url = (await trackUrl(song)) ?? "";
    expect(url).toMatch(/^\/@track\/[0-9a-f-]{36}$/);
    expect(await trackUrl(song)).toBe(url);
    expect(await get(url)).toEqual({ status: 200, type: "audio/mpeg", body: "0123456789" });
    expect(await get(url, { range: "bytes=3-5" })).toMatchObject({ status: 206, body: "345" });
    expect((await get(url, { "sec-fetch-site": "cross-site" })).status).toBe(403); // another website
    expect((await get("/@track/guess")).status).toBe(404);
    expect(await trackUrl(path.join(dir, "index.html"))).toBeNull(); // not audio
    fs.rmSync(song);
    expect((await get(url)).status).toBe(404);
    expect(await trackUrl(song)).toBeNull();
    await new Promise((ok) => server.close(ok));
    fs.rmSync(dir, { recursive: true });
  });
});

describe("background analysis", () => {
  it("skips the ID3 tag in front of the music", async () => {
    const { id3Size } = await import("@/library/id3");
    expect(id3Size(Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 2, 1]))).toBe(267);
    expect(id3Size(Uint8Array.from([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0]))).toBe(0);
    expect(id3Size(new Uint8Array(3))).toBe(0);
  });
});
