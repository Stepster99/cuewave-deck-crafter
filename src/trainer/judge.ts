/** Turns what somebody did during an exercise into a result. Pure, tested in trainer.test.ts. */
import type { Lesson, Snap, Unit } from "./lessons";

export interface Frame extends Snap {
  /** Beats relative to the moment the movement was due. */
  b: number;
}
export interface Chip {
  label: string;
  text: string;
  ok: boolean;
}
/** Drawing of the try; all positions in beats. */
export type View =
  | {
      type: "bars";
      from: number;
      to: number;
      rows: { label: string; deck: "A" | "B"; spans: [number, number][] }[];
      box: { from: number; to: number; text: string } | null;
      marks: number[];
    }
  | {
      type: "curve";
      from: number;
      to: number;
      points: [number, number][];
      ideal: [number, number][];
    }
  | { type: "dots"; max: number; dots: (number | null)[]; goal: number }
  | { type: "rounds"; rounds: boolean[] };
export interface Result {
  value: number;
  ok: boolean;
  chips: Chip[];
  tip: string;
  view: View;
  /** Beat (1–3) that was tapped as the "1" although the app counts from another one. */
  one?: number;
}

export const fmt = (v: number, unit: Unit) =>
  unit === "s"
    ? `${v.toFixed(1).replace(".", ",")} s`
    : unit === "Fehler"
      ? `${v}`
      : `${Math.round(v)} ${unit}`;
const sec = (v: number) => fmt(Math.abs(v), "s");

/** The bass of a deck counts as audible above this level (about −9 dB). */
const BASS_ON = 0.35;
const open = (vol: number) => Math.min(1, vol / 0.7);
export const bassA = (s: Snap) =>
  10 ** (s.loA / 20) * open(s.volA) * Math.min(1, Math.cos((s.xf * Math.PI) / 2) * 1.42) >= BASS_ON;
export const bassB = (s: Snap) =>
  10 ** (s.loB / 20) * open(s.volB) * Math.min(1, Math.sin((s.xf * Math.PI) / 2) * 1.42) >= BASS_ON;

/** From which beat on `is` holds without a break until the end (the end itself if it never does). */
function since(f: readonly Frame[], is: (s: Frame) => boolean): number {
  let i = f.length;
  while (i > 0 && is(f[i - 1]!)) i--;
  return (f[i] ?? f[f.length - 1])?.b ?? 0;
}

function spans(f: readonly Frame[], is: (s: Frame) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let from: number | null = null;
  for (const x of f) {
    if (is(x)) from ??= x.b;
    else if (from !== null) {
      out.push([from, x.b]);
      from = null;
    }
  }
  const end = f[f.length - 1]?.b;
  if (from !== null && end !== undefined) out.push([from, end]);
  return out;
}

export const avgOff = (f: readonly Frame[]) => {
  const o = f.flatMap((x) => (x.off === null ? [] : [Math.abs(x.off) * 1000]));
  return o.length ? o.reduce((s, v) => s + v, 0) / o.length : 0;
};
const when = (s: number) =>
  Math.abs(s) < 0.15 ? "Genau richtig" : `${sec(s)} zu ${s < 0 ? "früh" : "spät"}`;

/** Bass swap. `len` = seconds per beat, `goal` in seconds. */
export function judgeSwap(
  f: readonly Frame[],
  len: number,
  goal: number,
  toRight: boolean,
): Result {
  const aOff = since(f, (x) => !bassA(x));
  const bOn = since(f, bassB);
  const gap = (aOff - bOn) * len; // + = both at once, − = none at all
  const moment = ((aOff + bOn) / 2) * len;
  const both = gap >= 0;
  const gapOk = Math.abs(gap) < goal;
  const momentOk = Math.abs(moment) < goal;
  const gapText =
    Math.abs(gap) < 0.1 ? "Genau zusammen" : `${sec(gap)} ${both ? "doppelt" : "ohne Bass"}`;
  const end = f[f.length - 1];
  const across = !toRight || (end?.xf ?? 0) >= 0.95;
  const chips: Chip[] = [{ label: "Bässe", text: gapText, ok: gapOk }];
  // With the hands apart there is no single moment to talk about yet.
  if (gapOk) chips.push({ label: "Moment", text: when(moment), ok: momentOk });
  if (toRight)
    chips.push({
      label: "Crossfader",
      text: across ? "Ganz rechts" : "Nicht ganz rechts",
      ok: across,
    });
  const lateA = Math.abs(aOff) >= Math.abs(bOn);
  let tip = "Merk dir das Gefühl in den Händen und mach es genau so nochmal.";
  if (!gapOk) {
    if (both)
      tip = lateA
        ? "Lied A war spät dran. Dreh LOW links schon auf dem Schlag, nicht erst danach."
        : "LOW rechts kam zu früh. Warte damit, bis du auch links drehst.";
    else
      tip = lateA
        ? "LOW links war zu früh unten. Warte, bis du auch rechts drehst."
        : "LOW rechts kam zu spät. Dreh beide Regler im selben Moment.";
  } else if (!momentOk)
    tip = `Beide Hände zusammen, das sitzt. Nur etwas zu ${moment < 0 ? "früh: zähl bis zum Schluss mit" : "spät: fang genau auf dem Schlag an"}.`;
  else if (!across) tip = "Der Tausch sitzt. Schieb danach den Crossfader noch ganz nach rechts.";
  return {
    value: Math.abs(gap),
    ok: gapOk && momentOk && across,
    chips,
    tip,
    view: {
      type: "bars",
      from: -8,
      to: Math.max(4, Math.min(16, end?.b ?? 8)),
      rows: [
        { label: "Bass A", deck: "A", spans: spans(f, bassA) },
        { label: "Bass B", deck: "B", spans: spans(f, bassB) },
      ],
      box:
        Math.abs(gap) < 0.25
          ? null
          : {
              from: Math.min(aOff, bOn),
              to: Math.max(aOff, bOn),
              text: gapText,
            },
      marks: [0],
    },
  };
}

/** LOW down at 0 and back up at beat 16. */
export function judgeLow(f: readonly Frame[], len: number, goal: number): Result {
  const down = f.find((x) => !bassA(x))?.b ?? f[f.length - 1]?.b ?? 0;
  const after = f.filter((x) => x.b > down);
  const up = after.find(bassA)?.b ?? Math.max(24, f[f.length - 1]?.b ?? 24);
  const d1 = down * len;
  const d2 = (up - 16) * len;
  const value = (Math.abs(d1) + Math.abs(d2)) / 2;
  const ok1 = Math.abs(d1) < goal;
  const ok2 = Math.abs(d2) < goal;
  const worse = Math.abs(d1) >= Math.abs(d2) ? d1 : d2;
  const which = worse === d1 ? "beim Runterdrehen" : "beim Zurückdrehen";
  return {
    value,
    ok: ok1 && ok2,
    chips: [
      { label: "Bass raus", text: when(d1), ok: ok1 },
      { label: "Bass rein", text: when(d2), ok: ok2 },
    ],
    tip:
      ok1 && ok2
        ? "Sauber. Achte beim nächsten Mal darauf, wie leer es ohne Bass klingt."
        : worse > 0
          ? `Du warst ${which} spät dran. Leg die Hand schon vorher an den Regler und dreh zügig.`
          : `Du warst ${which} zu früh. Zähl laut mit und dreh erst bei 0.`,
    view: {
      type: "bars",
      from: -8,
      to: 24,
      rows: [{ label: "Bass A", deck: "A", spans: spans(f, bassA) }],
      box: null,
      marks: [0, 16],
    },
  };
}

/** Even crossfade over 16 beats starting at `at`. */
export function judgeFade(f: readonly Frame[], goal: number, at: number, full: boolean): Result {
  const ideal = (b: number) => Math.max(0, Math.min(1, (b - at) / 16));
  const part = f.filter((x) => x.b >= at - 4 && x.b <= at + 20);
  const dev = part.map((x) => x.xf - ideal(x.b));
  const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 1);
  const value = Math.round(mean(dev.map(Math.abs)) * 1000) / 10;
  const lead = mean(dev);
  const end = f[f.length - 1]?.xf ?? 0;
  const smooth = value < goal;
  const across = end >= 0.95;
  const first = part.find((x) => x.xf > 0.05)?.b ?? at + 20;
  const last = part.find((x) => x.xf >= 0.95)?.b ?? at + 20;
  const chips: Chip[] = [
    { label: "Gleichmäßig", text: `${fmt(value, "%")} daneben`, ok: smooth },
    {
      label: "Dauer",
      text: across ? `${Math.max(0, Math.round(last - first))} Schläge` : "Nicht angekommen",
      ok: across && last - first >= 8,
    },
  ];
  const beats = part.filter((x) => x.b >= at);
  const off = avgOff(beats);
  const ran = !full || f.some((x) => x.playB);
  const inTime = !full || (ran && off < 40);
  if (full)
    chips.unshift({
      label: "Takt",
      text: !ran
        ? "Deck B lief nicht"
        : off < 1
          ? "Genau zusammen"
          : `${Math.round(off)} ms daneben`,
      ok: inTime,
    });
  let tip = "Sehr gleichmäßig. Genau so klingt ein weicher Übergang.";
  if (!ran)
    tip = "Deck B lief noch nicht. Drück zuerst bei 0 auf PLAY, dann erst kommt der Crossfader.";
  else if (!inTime)
    tip = "Die Schläge lagen auseinander. Drück gleich nach PLAY noch einmal SYNC auf Deck B.";
  else if (!across) tip = "Schieb den Crossfader bis ganz an den rechten Rand.";
  else if (!smooth)
    tip =
      last - first < 8
        ? "Das ging zu schnell. Stell dir vor, du brauchst für jeden Schlag nur ein kleines Stück."
        : lead < 0
          ? "Du warst etwas hinterher. Fang genau bei 0 an, auch wenn es sich früh anfühlt."
          : "Du warst etwas zu schnell. In der Mitte solltest du erst nach 8 Schlägen sein.";
  const step = Math.max(1, Math.floor(part.length / 120));
  return {
    value,
    ok: smooth && across && inTime,
    chips,
    tip,
    view: {
      type: "curve",
      from: at - 4,
      to: at + 20,
      points: part.filter((_, i) => i % step === 0).map((x) => [x.b, x.xf]),
      ideal: [
        [at - 4, 0],
        [at, 0],
        [at + 16, 1],
        [at + 20, 1],
      ],
    },
  };
}

/** Start of deck B; `late` in beats after the due moment. */
export function judgeStart(late: number, len: number, goal: number): Result {
  const ms = Math.round(late * len * 1000);
  const value = Math.abs(ms);
  const ok = value < goal;
  const beats = Math.round(late);
  const side = ms < 0 ? "früh" : "spät";
  return {
    value,
    ok,
    chips: [
      { label: "Dein Start", text: value < 15 ? "Genau drauf" : `${value} ms zu ${side}`, ok },
      {
        label: "Richtiger Schlag",
        text: beats === 0 ? "Ja" : `${Math.abs(beats)} Schläge zu ${side}`,
        ok: beats === 0,
      },
    ],
    tip: ok
      ? "Stark. Den kleinen Rest gleicht SYNC aus."
      : beats !== 0
        ? "Das war ein anderer Schlag. Zähl laut 4, 3, 2, 1 und drück auf das Wort danach."
        : ms > 0
          ? "Du wartest, bis du den Schlag hörst. Drück im Rhythmus mit, als würdest du mitklatschen."
          : "Etwas zu eilig. Wipp mit dem Fuß mit und drück genau mit dem Fuß.",
    view: { type: "dots", max: 300, dots: [Math.abs(ms) > 300 ? null : ms], goal },
  };
}

/** Taps on the "1"; `taps` are beat positions counted from the grid. */
export function judgeTaps(taps: readonly number[], len: number, goal: number): Result {
  const phase = (t: number) => ((Math.round(t) % 4) + 4) % 4;
  const votes = [0, 0, 0, 0];
  for (const t of taps) votes[phase(t)]!++;
  const one = votes.indexOf(Math.max(...votes));
  const dots = taps.map((t) =>
    phase(t) === one ? Math.round((t - Math.round(t)) * len * 1000) : null,
  );
  const hit = dots.filter((d): d is number => d !== null);
  const value = Math.round(hit.reduce((s, d) => s + Math.abs(d), 0) / (hit.length || 1));
  const same = hit.length >= taps.length - 1;
  const close = value < goal;
  const lean = hit.reduce((s, d) => s + d, 0) / (hit.length || 1);
  return {
    value,
    ok: same && close,
    chips: [
      { label: "Gleiche Stelle", text: `${hit.length} von ${taps.length}`, ok: same },
      { label: "Genauigkeit", text: `${value} ms daneben`, ok: close },
    ],
    tip: !same
      ? "Du bist zwischendurch auf einen anderen Schlag gerutscht. Zähl laut mit: 1, 2, 3, 4."
      : !close
        ? `Du tippst meist etwas zu ${lean > 0 ? "spät" : "früh"}. Wipp mit dem Fuß mit und tippe genau mit.`
        : "Das sitzt. Probier es auch mal mit einem Lied, das du noch nicht kennst.",
    view: {
      type: "dots",
      max: 300,
      dots: dots.map((d) => (d !== null && Math.abs(d) > 300 ? null : d)),
      goal,
    },
    ...(same && one !== 0 ? { one } : {}),
  };
}

export function judgeEar(rounds: readonly { two: boolean; said: boolean }[], goal: number): Result {
  const wrong = rounds.filter((r) => r.two !== r.said);
  const missed = wrong.filter((r) => r.two).length;
  const ok = wrong.length < goal;
  return {
    value: wrong.length,
    ok,
    chips: [{ label: "Richtig", text: `${rounds.length - wrong.length} von ${rounds.length}`, ok }],
    tip: !wrong.length
      ? "Alles richtig gehört. Genau dieses Ohr brauchst du beim Tauschen."
      : missed >= wrong.length - missed
        ? "Zwei Bässe erkennst du am Wummern: Es klingt voller, aber unscharf. Kopfhörer helfen."
        : "Ein einzelner Bass klingt klar und trocken. Lass dich nicht von der Lautstärke täuschen.",
    view: { type: "rounds", rounds: rounds.map((r) => r.two === r.said) },
  };
}

/** Did anything move since the first frame? */
export function moved(f: readonly Frame[]): boolean {
  const a = f[0];
  return (
    !!a &&
    f.some(
      (x) =>
        Math.abs(x.loA - a.loA) > 4 ||
        Math.abs(x.loB - a.loB) > 4 ||
        Math.abs(x.xf - a.xf) > 0.05 ||
        x.playB !== a.playB,
    )
  );
}

export function judge(l: Lesson, f: readonly Frame[], len: number, goal: number): Result {
  switch (l.kind) {
    case "low":
      return judgeLow(f, len, goal);
    case "fade":
      return judgeFade(f, goal, 0, false);
    case "full":
      return judgeFade(f, goal, 16, true);
    case "start":
      return judgeStart(f.find((x) => x.playB)?.b ?? 0, len, goal);
    default:
      return judgeSwap(f, len, goal, l.kind === "mix");
  }
}

// ---- progress -----------------------------------------------------------------
export interface Try {
  v: number;
  ok: boolean;
  /** Day of the try (toDateString). */
  d: string;
}
/** Failed (or good) tries in a row at the end. */
export const streak = (t: readonly Try[], ok: boolean) => {
  let n = 0;
  while (n < t.length && t[t.length - 1 - n]!.ok === ok) n++;
  return n;
};

/** Headline of the result: honest, but always with something to hold on to. `tries` includes this one. */
export function headline(tries: readonly Try[], good: number, needed: number): string {
  const now = tries[tries.length - 1];
  if (!now) return "";
  const today = tries.filter((t) => t.d === now.d);
  const before = today.slice(0, -1);
  if (now.ok) {
    if (good === needed) return "Übung geschafft!";
    return streak(tries, true) >= 3 ? "Schon wieder gut. Das sitzt langsam." : "Guter Versuch!";
  }
  if (!before.length) return "Guter Anfang. Jetzt weißt du, worum es geht.";
  const best = before.reduce((b, t, i) => (t.v < before[b]!.v ? i : b), 0);
  if (now.v < before[best]!.v) return "Noch nicht ganz, aber dein bester Versuch heute.";
  if (now.v < before[before.length - 1]!.v) return "Noch nicht ganz, aber besser als eben.";
  return `Der war schwerer. Versuch ${best + 1} war schon besser, das kannst du also.`;
}
