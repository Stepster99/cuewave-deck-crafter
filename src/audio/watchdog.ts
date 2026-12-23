/**
 * Keeps the sound alive. A filter that has swallowed one broken value puts out broken values for
 * ever, and because all decks and the beats share one output, everything goes silent while the app
 * seems to run on. Ten times a second the decks and the output are checked and repaired.
 */
import { log, useStore } from "@/store";
import { decks } from "./decks";
import { ctx, outBroken, outputParked, reopenOutput, resume, rebuildLimiter } from "./engine";

let started = false;
let lastTime = 0;
let stalledSince = 0;
let nextReopen = 0;
let woken = false;

function report(what: string) {
  const at = new Date().toLocaleTimeString("de-DE");
  useStore.setState({ soundIssue: `${at}: ${what}` });
  log(`Tonstörung automatisch behoben (${what})`);
}

function check() {
  for (const d of Object.values(decks))
    if (d.broken()) {
      d.heal();
      report(`Klangregler Deck ${d.id}, „${d.title}“`);
    }
  if (outBroken() && !Object.values(decks).some((d) => d.broken())) {
    rebuildLimiter();
    report("Ausgang");
  }

  const playing = Object.values(decks).some((d) => d.playing);
  const now = performance.now();
  if (outputParked() && now >= nextReopen) {
    nextReopen = now + 5000;
    void reopenOutput()
      .then(() => report("Soundkarte wieder da"))
      .catch(() => {});
    return;
  }
  if (!playing || ctx.currentTime !== lastTime) {
    lastTime = ctx.currentTime;
    stalledSince = now;
    return;
  }
  // A song is playing but the audio clock stands still: the sound card was lost or put to sleep.
  if (now - stalledSince < 1000 || now < nextReopen) return;
  if (ctx.state !== "running" && !woken) {
    woken = true; // waking it up is often enough
    stalledSince = now;
    void ctx.resume().catch(() => {});
    return;
  }
  woken = false;
  nextReopen = now + 5000;
  void reopenOutput().then(
    () => report("Soundkarte neu geöffnet"),
    () => log("Soundkarte antwortet nicht – ist sie angeschlossen?"),
  );
}

export function startWatchdog() {
  if (started) return;
  started = true;
  setInterval(check, 100);
}

/** Button in the audio menu: rebuild everything between the songs and the sound card. */
export async function restartSound() {
  for (const d of Object.values(decks)) d.heal();
  rebuildLimiter();
  resume();
  try {
    await reopenOutput();
    log("Ton neu gestartet");
  } catch {
    log("Soundkarte antwortet nicht – ist sie angeschlossen?");
  }
}
