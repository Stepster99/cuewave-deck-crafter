/** Main loop: decks, LEDs and every UI readout update once per animation frame. */
import { decks } from "@/audio/decks";
import { updateLeds } from "@/midi/midi";

const subs = new Set<() => void>();
let started = false;

/** Subscribe a per-frame UI update; returns the unsubscribe function. */
export function onFrame(cb: () => void) {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

export function startLoop() {
  if (started) return;
  started = true;
  const tick = () => {
    decks.A.frame();
    decks.B.frame();
    updateLeds();
    for (const cb of subs) cb();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
