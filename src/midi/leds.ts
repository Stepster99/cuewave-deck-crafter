/** Button/LED state derived from the decks — shown on screen and sent to the controller. */
import { decks } from "@/audio/decks";
import { DECK_IDS, otherDeck } from "@/controls/defs";

export function ledState(): Record<string, boolean> {
  const s: Record<string, boolean> = {};
  for (const dk of DECK_IDS) {
    const d = decks[dk];
    const o = decks[otherDeck(dk)];
    s[`${dk}.play`] = d.playing;
    s[`${dk}.cue`] = !d.playing && Math.abs(d.pos() - d.cuePt) < 0.03 && !!d.duration;
    s[`${dk}.pfl`] = d.pfl;
    s[`${dk}.keylock`] = d.keylock;
    s[`${dk}.hcdel`] = d.hcDel;
    s[`${dk}.sync`] = !!d.bpm && !!o.bpm && Math.abs(d.bpm * d.rate - o.bpm * o.rate) < 0.05;
    d.hot.forEach((h, i) => (s[`${dk}.hc${i + 1}`] = h != null));
    for (const b of [1, 4, 8]) s[`${dk}.loop${b}`] = d.loop?.beats === b;
  }
  return s;
}
