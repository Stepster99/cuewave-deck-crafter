/** Beat styles: one bar in 16 steps per sound. x = full, o = medium, - = soft, . = nothing. */
import type { Drum } from "./sounds";

export const LAYERS = ["kick", "clap", "hats", "perc", "bass"] as const;
export type Layer = (typeof LAYERS)[number];
export const LAYER_LABEL: Record<Layer, string> = {
  kick: "Kick",
  clap: "Clap",
  hats: "Hi-Hats",
  perc: "Percussion",
  bass: "Bass",
};

export interface Style {
  id: string;
  label: string;
  /** Tempo range the style feels at home in. */
  from: number;
  to: number;
  /** 0 = straight; share of a step by which every second step comes later. */
  swing: number;
  layers: Record<Exclude<Layer, "bass">, [Drum, string][]>;
  /** Semitones above the key's root per step, "." = rest. */
  bass: string;
}

export const STYLES: Style[] = [
  {
    id: "house",
    label: "House",
    from: 116,
    to: 129,
    swing: 0.08,
    layers: {
      kick: [["kick", "x...x...x...x..."]],
      clap: [["clap", "....x.......x..."]],
      hats: [
        ["openHat", "..x...x...x...x."],
        ["hat", "x-.-x-.-x-.-x-.-"],
      ],
      perc: [
        ["shaker", "-o-o-o-o-o-o-o-o"],
        ["bongoHi", "...x..o....x..o."],
        ["bongoLo", "......x.......x."],
      ],
    },
    bass: "..0..0..0..0..7.",
  },
  {
    id: "dance",
    label: "Eurodance",
    from: 129,
    to: 150,
    swing: 0,
    layers: {
      kick: [["kickHard", "x...x...x...x..."]],
      clap: [
        ["snare", "....x.......x..."],
        ["clap", "....o.......o..."],
      ],
      hats: [
        ["openHat", "..x...x...x...x."],
        ["hat", "o-.-o-.-o-.-o-.-"],
      ],
      perc: [
        ["ride", "x...x...x...x..."],
        ["tamb", "..o...o...o...o."],
      ],
    },
    bass: "..00..00..00..00",
  },
  {
    id: "schlager",
    label: "Schlager-Party",
    from: 126,
    to: 140,
    swing: 0,
    layers: {
      kick: [["kick", "x...x...x...x..."]],
      clap: [
        ["clap", "....x.......x..."],
        ["snare", "....o.......o.-o"],
      ],
      hats: [["hat", "o.x.o.x.o.x.o.x."]],
      perc: [
        ["tamb", "o-x-o-x-o-x-o-x-"],
        ["cowbell", "x.......o......."],
      ],
    },
    bass: "0...7...0...7...",
  },
  {
    id: "reggaeton",
    label: "Reggaeton",
    from: 84,
    to: 108,
    swing: 0,
    layers: {
      kick: [["kick808", "x...x...x...x..."]],
      clap: [["snare", "...x..x....x..x."]],
      hats: [["hat", "x.o.x.o.x.o.x.o."]],
      perc: [
        ["shaker", "--o---o---o---o-"],
        ["bongoHi", "......x.......x."],
        ["bongoLo", "...o.......o...."],
      ],
    },
    bass: "0..0..0.0..0..0.",
  },
  {
    id: "hiphop",
    label: "Hip-Hop",
    from: 68,
    to: 104,
    swing: 0.16,
    layers: {
      kick: [["kick808", "x.....x..x......"]],
      clap: [["snare", "....x.......x..."]],
      hats: [
        ["hat", "x.o.x.o.x.o.x.oo"],
        ["openHat", "..............-."],
      ],
      perc: [
        ["rim", ".......o..-....."],
        ["tamb", "....-.......-..."],
      ],
    },
    bass: "0.....0..0......",
  },
  {
    id: "festival",
    label: "Festival",
    from: 124,
    to: 132,
    swing: 0,
    layers: {
      kick: [["kickHard", "x...x...x...x..."]],
      clap: [
        ["clap", "....x.......x..."],
        ["snare", "....x.......x..."],
      ],
      hats: [["openHat", "..x...x...x...x."]],
      perc: [
        ["bongoLo", "x..x..x...x..x.."],
        ["bongoHi", "..o..o..o..o..oo"],
        ["ride", "x...x...x...x..."],
      ],
    },
    bass: "0..0..0...0..0..",
  },
];
export const styleById = (id: string) => STYLES.find((s) => s.id === id);

/** Style that suits a tempo (also when the tempo was detected at half or double speed). */
export function styleFor(bpm: number): Style {
  const off = (s: Style) =>
    Math.min(
      ...[bpm, bpm * 2, bpm / 2].map((b, i) => Math.max(0, s.from - b, b - s.to) + (i ? 5 : 0)),
    );
  return STYLES.reduce((a, b) => (off(b) < off(a) ? b : a));
}

const LEVEL: Record<string, number> = { x: 1, o: 0.6, "-": 0.32 };
export const stepLevel = (pattern: string, step: number) => LEVEL[pattern[step % 16] ?? "."] ?? 0;
export const bassStep = (pattern: string, step: number) => {
  const c = pattern[step % 16];
  return c === undefined || c === "." ? null : parseInt(c, 16);
};
