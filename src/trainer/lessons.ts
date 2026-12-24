/** The learning path: what is practised, what has to be set up first and what happens when. */

/** What the trainer sees of decks and mixer at one moment. */
export interface Snap {
  playA: boolean;
  playB: boolean;
  volA: number;
  volB: number;
  /** EQ LOW in dB (−24 … 6). */
  loA: number;
  loB: number;
  /** Crossfader, 0 = A, 1 = B. */
  xf: number;
  /** Beat of deck B against deck A in seconds (+ = B is ahead), null while not both play. */
  off: number | null;
  /** Difference of the two tempos in BPM. */
  tempo: number;
}

export type Hint = readonly [ctl: string, label: string];
export interface Check {
  text: string;
  test: (s: Snap) => boolean;
  hints: readonly Hint[];
}
const inMiddle = (db: number) => Math.abs(db) <= 3;

export const CHECKS = {
  playA: { text: "PLAY auf Deck A drücken", test: (s) => s.playA, hints: [["A.play", "PLAY"]] },
  playB: { text: "PLAY auf Deck B drücken", test: (s) => s.playB, hints: [["B.play", "PLAY"]] },
  readyB: { text: "Deck B anhalten", test: (s) => !s.playB, hints: [["B.play", "STOPP"]] },
  volA: { text: "Regler VOL A hochschieben", test: (s) => s.volA >= 0.5, hints: [["A.vol", "↑"]] },
  volB: { text: "Regler VOL B hochschieben", test: (s) => s.volB >= 0.5, hints: [["B.vol", "↑"]] },
  sync: {
    text: "SYNC auf Deck B drücken",
    test: (s) => Math.abs(s.tempo) < 0.1 && (s.off === null || Math.abs(s.off) < 0.06),
    hints: [["B.sync", "SYNC"]],
  },
  lowAMid: {
    text: "LOW links in die Mitte",
    test: (s) => inMiddle(s.loA),
    hints: [["A.lo", "Mitte"]],
  },
  lowBMid: {
    text: "LOW rechts in die Mitte",
    test: (s) => inMiddle(s.loB),
    hints: [["B.lo", "Mitte"]],
  },
  lowBDown: {
    text: "LOW rechts ganz runter",
    test: (s) => s.loB <= -18,
    hints: [["B.lo", "↓ LOW"]],
  },
  xfLeft: {
    text: "Crossfader ganz nach links",
    test: (s) => s.xf <= 0.04,
    hints: [["xfader", "← links"]],
  },
  xfA: {
    text: "Crossfader nach links oder in die Mitte",
    test: (s) => s.xf <= 0.6,
    hints: [["xfader", "← links"]],
  },
  xfMid: {
    text: "Crossfader in die Mitte",
    test: (s) => s.xf >= 0.35 && s.xf <= 0.65,
    hints: [["xfader", "Mitte"]],
  },
} as const satisfies Record<string, Check>;
export type CheckId = keyof typeof CHECKS;
export const check = (id: CheckId): Check => CHECKS[id];

export interface Cue {
  /** Beats after the zero of the countdown. */
  at: number;
  /** For movements that take a while: beats they should last. */
  len?: number;
  title: string;
  text: string;
  /** Short form for the list of steps. */
  step: string;
  hints: readonly Hint[];
}

export type Kind = "tap" | "start" | "fade" | "full" | "low" | "ear" | "swap" | "mix";
export type Unit = "ms" | "s" | "%" | "Fehler";

export interface Lesson {
  id: string;
  level: number;
  name: string;
  /** Missing = not built yet, only shown on the path. */
  kind?: Kind;
  why: string;
  /** What to do, for practising without help. */
  task: string;
  setup: readonly CheckId[];
  cues: readonly Cue[];
  /** A try is good below this value. */
  goal: number;
  unit: Unit;
  /** What the value says (title of the history chart). */
  measure: string;
  /** Deck B: runs along in time, waits at its start, or is not needed. */
  b: "run" | "wait" | "none";
  /** Both songs repeat 32 beats, so there is always another chance. */
  loop: boolean;
  /** Works by ear only: never a countdown. */
  blind?: boolean;
  /** Smaller exercise to fall back on. */
  easier?: string;
}

export const LEVELS = [
  "Überblenden",
  "Bässe tauschen",
  "Einstieg vorbereiten",
  "Ohne SYNC",
] as const;

const SWAP: Cue = {
  at: 0,
  title: "Bässe tauschen",
  text: "Bei 0 beide zugleich: LOW links runter, LOW rechts in die Mitte.",
  step: "Bei 0 beide LOW drehen",
  hints: [
    ["A.lo", "↓ LOW"],
    ["B.lo", "↑ LOW"],
  ],
};
const swapSetup = [
  "playA",
  "playB",
  "volA",
  "volB",
  "sync",
  "xfMid",
  "lowAMid",
  "lowBDown",
] as const;

const later = (id: string, level: number, name: string): Lesson => ({
  id,
  level,
  name,
  why: "",
  task: "",
  setup: [],
  cues: [],
  goal: 1,
  unit: "s",
  measure: "",
  b: "none",
  loop: false,
});

export const LESSONS: readonly Lesson[] = [
  {
    id: "eins",
    level: 1,
    name: "Die „1“ hören",
    kind: "tap",
    why: "Musik zählt immer 1, 2, 3, 4. Neue Teile beginnen auf der „1“. Wer sie hört, weiß, wann er dran ist.",
    task: "Tippe achtmal genau auf die „1“.",
    setup: ["playA", "volA", "readyB", "xfA"],
    cues: [],
    goal: 100,
    unit: "ms",
    measure: "So weit lagst du neben dem Schlag",
    b: "none",
    loop: true,
  },
  {
    id: "start",
    level: 1,
    name: "Im Takt starten",
    kind: "start",
    why: "Startet das zweite Lied genau auf der „1“, laufen beide Lieder von Anfang an zusammen.",
    task: "Starte Deck B, wenn bei Lied A ein neuer Teil beginnt.",
    setup: ["playA", "volA", "volB", "xfMid", "readyB", "sync"],
    cues: [
      {
        at: 0,
        title: "Lied B starten",
        text: "Zähl laut mit und drück bei 0 auf PLAY von Deck B.",
        step: "Bei 0 PLAY auf Deck B",
        hints: [["B.play", "PLAY"]],
      },
    ],
    goal: 100,
    unit: "ms",
    measure: "So weit lag dein Start neben dem Schlag",
    b: "wait",
    loop: true,
    easier: "eins",
  },
  {
    id: "fader",
    level: 1,
    name: "Crossfader schieben",
    kind: "fade",
    why: "Schiebst du langsam und gleichmäßig, merkt niemand, wo das eine Lied aufhört.",
    task: "Schieb den Crossfader in 16 Schlägen gleichmäßig nach rechts, wenn ein neuer Teil beginnt.",
    setup: ["playA", "playB", "volA", "volB", "sync", "lowAMid", "lowBMid", "xfLeft"],
    cues: [
      {
        at: 0,
        len: 16,
        title: "Crossfader schieben",
        text: "Ab 0 langsam und gleichmäßig nach rechts, 16 Schläge lang.",
        step: "Ab 0 in 16 Schlägen nach rechts",
        hints: [["xfader", "→ langsam"]],
      },
    ],
    goal: 15,
    unit: "%",
    measure: "So weit warst du vom gleichmäßigen Weg weg",
    b: "run",
    loop: true,
  },
  {
    id: "ganz",
    level: 1,
    name: "Ganzer Übergang",
    kind: "full",
    why: "Jetzt kommt alles zusammen: starten, angleichen, überblenden. Das ist schon ein echter Mix.",
    task: "Starte Lied B zu einem neuen Teil und schieb 16 Schläge später den Crossfader nach rechts.",
    setup: ["playA", "volA", "volB", "lowAMid", "lowBMid", "xfLeft", "readyB", "sync"],
    cues: [
      {
        at: 0,
        title: "Lied B starten",
        text: "Bei 0 PLAY auf Deck B. Danach nochmal SYNC, das rückt die Schläge gerade.",
        step: "Bei 0 PLAY, dann SYNC auf Deck B",
        hints: [
          ["B.play", "PLAY"],
          ["B.sync", "dann SYNC"],
        ],
      },
      {
        at: 16,
        len: 16,
        title: "Crossfader schieben",
        text: "Ab 0 langsam und gleichmäßig nach rechts, 16 Schläge lang.",
        step: "16 Schläge später Crossfader nach rechts",
        hints: [["xfader", "→ langsam"]],
      },
    ],
    goal: 20,
    unit: "%",
    measure: "So weit warst du vom gleichmäßigen Weg weg",
    b: "wait",
    loop: true,
    easier: "fader",
  },
  {
    id: "low",
    level: 2,
    name: "LOW kennenlernen",
    kind: "low",
    why: "LOW regelt den Bass. Er trägt das Lied, deshalb hört man hier jede Bewegung sofort.",
    task: "Dreh LOW links zu einem neuen Teil ganz runter und 16 Schläge später zurück in die Mitte.",
    setup: ["playA", "volA", "readyB", "xfA", "lowAMid"],
    cues: [
      {
        at: 0,
        title: "Bass raus",
        text: "Bei 0 LOW links zügig ganz runterdrehen.",
        step: "Bei 0 LOW links runter",
        hints: [["A.lo", "↓ LOW"]],
      },
      {
        at: 16,
        title: "Bass wieder rein",
        text: "Bei 0 LOW links zurück in die Mitte.",
        step: "16 Schläge später zurück in die Mitte",
        hints: [["A.lo", "↑ Mitte"]],
      },
    ],
    goal: 1,
    unit: "s",
    measure: "So weit lagst du neben dem Moment",
    b: "none",
    loop: true,
  },
  {
    id: "doppelt",
    level: 2,
    name: "Doppelten Bass hören",
    kind: "ear",
    why: "Zwei Bässe zugleich klingen matschig. Erst wenn du das hörst, weißt du, wann du tauschen musst.",
    task: "Hör genau hin: Läuft ein Bass oder laufen zwei?",
    setup: ["playA", "playB", "volA", "volB", "sync", "xfMid", "lowAMid"],
    cues: [],
    goal: 2,
    unit: "Fehler",
    measure: "So oft lagst du daneben",
    b: "run",
    loop: true,
  },
  {
    id: "schleife",
    level: 2,
    name: "Tausch in der Schleife",
    kind: "swap",
    why: "Zwei Bässe zugleich klingen matschig. Tauschst du sie auf einen Schlag, bleibt der Druck da.",
    task: "Tausche die Bässe, wenn ein neuer Teil beginnt.",
    setup: swapSetup,
    cues: [SWAP],
    goal: 1,
    unit: "s",
    measure: "Abstand zwischen beiden Bass-Reglern",
    b: "run",
    loop: true,
    easier: "low",
  },
  {
    id: "lied",
    level: 2,
    name: "Tausch im Lied",
    kind: "mix",
    why: "Im echten Mix läuft das Lied weiter. Nach dem Tausch übernimmt Lied B ganz.",
    task: "Tausche die Bässe zu einem neuen Teil und schieb danach den Crossfader nach rechts.",
    setup: swapSetup,
    cues: [
      SWAP,
      {
        at: 8,
        len: 8,
        title: "Crossfader nach rechts",
        text: "Jetzt Lied A ausblenden: Crossfader langsam ganz nach rechts.",
        step: "Danach Crossfader ganz nach rechts",
        hints: [["xfader", "→ langsam"]],
      },
    ],
    goal: 1,
    unit: "s",
    measure: "Abstand zwischen beiden Bass-Reglern",
    b: "run",
    loop: false,
    easier: "schleife",
  },
  {
    id: "gehoer",
    level: 2,
    name: "Nur nach Gehör",
    kind: "swap",
    why: "Auf der Party zählt niemand für dich mit. Hier vertraust du nur deinen Ohren.",
    task: "Hör zu und tausche die Bässe, wenn ein neuer Teil beginnt.",
    setup: swapSetup,
    cues: [SWAP],
    goal: 1,
    unit: "s",
    measure: "Abstand zwischen beiden Bass-Reglern",
    b: "run",
    loop: false,
    blind: true,
    easier: "lied",
  },
  later("einstieg", 3, "Guten Einstieg finden"),
  later("hotcue", 3, "Hot Cue setzen"),
  later("abcue", 3, "Vom Hot Cue starten"),
  later("tempo", 4, "Zu schnell oder langsam?"),
  later("jog", 4, "Mit dem Jog schieben"),
  later("angleichen", 4, "Tempo angleichen"),
  later("halten", 4, "Tempo halten"),
];
export const lesson = (id: string): Lesson => LESSONS.find((l) => l.id === id) ?? LESSONS[0]!;

/** Good tries that complete an exercise. They are never taken away again. */
export const NEEDED_GOOD = 5;
