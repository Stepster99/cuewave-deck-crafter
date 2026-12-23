/** One-time start-up of everything that lives outside React. */
import { decks } from "@/audio/decks";
import { resume } from "@/audio/engine";
import { startWatchdog } from "@/audio/watchdog";
import { restoreSamples } from "@/beats/engine";
import { listOutputs, restoreOutputs } from "@/audio/outputs";
import { DECK_IDS } from "@/controls/defs";
import { refreshLibrary, saveCues } from "@/library/library";
import { startScanner } from "@/library/scan";
import { handleMidi, initMidi } from "@/midi/midi";
import { registerPwa } from "@/pwa/register";
import { log, useStore } from "@/store";
import { bindKeyboard } from "./keyboard";
import { startLoop } from "./loop";

let done = false;

export function initApp() {
  if (done) return;
  done = true;

  for (const dk of DECK_IDS) {
    const d = decks[dk];
    d.onLost = () =>
      log(`Deck ${dk}: „${d.title}“ ist nicht lesbar (Datei verschoben oder Laufwerk getrennt?)`);
    d.onCues = () =>
      void saveCues(dk).catch(() => log("Cue-Punkte konnten nicht gespeichert werden"));
    d.onChange = () =>
      useStore.setState((s) => ({
        deckMeta: {
          ...s.deckMeta,
          [dk]: { title: d.title, bpm: d.bpm, key: d.key, duration: d.duration },
        },
      }));
  }

  startLoop();
  startWatchdog();
  bindKeyboard();
  document.addEventListener("pointerdown", resume, { once: true });
  navigator.mediaDevices?.addEventListener?.("devicechange", () => void listOutputs());
  void restoreOutputs();
  void restoreSamples().catch(() => {});
  refreshLibrary()
    .then(startScanner)
    .catch(() => log("Bibliothek nicht verfügbar (IndexedDB blockiert)"));
  void initMidi();
  void registerPwa();

  // Lets you feed raw MIDI bytes from the dev console without a controller.
  if (import.meta.env.DEV)
    (window as unknown as { webdjMidi: typeof handleMidi }).webdjMidi = handleMidi;
}
