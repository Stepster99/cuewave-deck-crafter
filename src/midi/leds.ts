/** Button/LED state derived from the decks — shown on screen and sent to the controller. */
import { decks } from "@/audio/decks";
import { echoOn, echoOutRunning } from "@/controls/actions";
import { DECK_IDS, otherDeck } from "@/controls/defs";
import { padOn, PADS } from "@/beats/engine";
import { modes, padTarget } from "@/controls/modes";

export function ledState(): Record<string, boolean> {
  const s: Record<string, boolean> = {};
  PADS.forEach((_, i) => (s[`smp${i + 1}`] = padOn(i)));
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
    const m = modes[dk];
    s[`${dk}.echoToggle`] = echoOn(dk);
    s[`${dk}.vinyl`] = m.vinyl;
    s[`${dk}.padMode`] = m.padMode !== "hotcue";
    s[`${dk}.acapella`] = m.kill?.mode === "acapella";
    s[`${dk}.instru`] = m.kill?.mode === "instru";
    for (let i = 0; i < 4; i++)
      // pads follow the pad mode the app keeps
      s[`${dk}.pad${i + 1}`] = !!s[padTarget(dk, i + 1)];
  }
  s["fadefx"] = echoOutRunning();
  s["filterlow"] = modes.filterLow;
  s["vinyl"] = modes.A.vinyl && modes.B.vinyl;
  return s;
}
