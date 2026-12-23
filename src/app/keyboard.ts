import { press } from "@/controls/actions";

const KEYS: Record<string, string> = {
  q: "A.play",
  w: "A.cue",
  e: "A.sync",
  r: "A.pfl",
  "1": "A.hc1",
  "2": "A.hc2",
  "3": "A.hc3",
  "4": "A.hc4",
  p: "B.play",
  o: "B.cue",
  i: "B.sync",
  u: "B.pfl",
  "7": "B.hc1",
  "8": "B.hc2",
  "9": "B.hc3",
  "0": "B.hc4",
  arrowup: "lib.up",
  arrowdown: "lib.down",
  arrowleft: "A.load",
  arrowright: "B.load",
};

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
    t.isContentEditable ||
    !!t.closest('[role="listbox"],[role="combobox"],[role="alertdialog"],[role="dialog"]'));

export function bindKeyboard() {
  addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const id = KEYS[e.key.toLowerCase()];
    if (id) {
      e.preventDefault();
      press(id, true);
    }
  });
  addEventListener("keyup", (e) => {
    if (typing(e.target)) return;
    const id = KEYS[e.key.toLowerCase()];
    if (id) press(id, false);
  });
}
