/** Where a library track's audio comes from: a stored copy, or the file at its place on the PC. */
import { desktopApi } from "@/desktop/bridge";
import type { Track } from "./db";

export class MissingFile extends Error {
  constructor(t: Track) {
    super(`Datei nicht gefunden: ${t.path ?? t.name}`);
  }
}

const streamUrl = async (t: Track) =>
  !t.blob && t.path ? ((await desktopApi()?.trackUrl?.(t.path)) ?? null) : null;

/** The whole file. */
export async function trackBlob(t: Track): Promise<Blob> {
  if (t.blob) return t.blob;
  const data = t.path ? await desktopApi()?.trackRead?.(t.path) : null;
  if (!data) throw new MissingFile(t);
  return new Blob([data as BlobPart]);
}

/** What a deck plays: desktop tracks are streamed from disk, stored copies come from the library. */
export const trackSource = async (t: Track): Promise<string | Blob> =>
  (await streamUrl(t)) ?? trackBlob(t);

/** Only the first `bytes` of the file (`whole` = that was all of it). */
export async function trackStart(t: Track, bytes: number): Promise<{ blob: Blob; whole: boolean }> {
  const url = await streamUrl(t);
  if (!url) {
    const b = await trackBlob(t);
    return { blob: b.slice(0, bytes), whole: b.size <= bytes };
  }
  const r = await fetch(url, { headers: { range: `bytes=0-${bytes - 1}` } });
  if (!r.ok) throw new MissingFile(t);
  const total = Number(r.headers.get("content-range")?.split("/")[1] ?? 0);
  return { blob: await r.blob(), whole: total <= bytes };
}
