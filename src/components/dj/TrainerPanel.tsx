import { ArrowLeft, Check as Tick } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { fmt, type View } from "@/trainer/judge";
import {
  check,
  lesson,
  LESSONS,
  LEVELS,
  NEEDED_GOOD,
  type Hint,
  type Lesson,
} from "@/trainer/lessons";
import {
  answerBass,
  easier,
  enough,
  isDone,
  loadSongs,
  moveOne,
  nextLesson,
  openTrainer,
  ROUNDS,
  selectLesson,
  setHelp,
  startLesson,
  tapOne,
  TAPS,
  togglePause,
  toPath,
  useTrainer,
  type Help,
  type TrainerState,
} from "@/trainer/run";

const btn =
  "flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-border bg-secondary px-3.5 text-[13px] font-semibold shadow-key transition-colors hover:border-primary disabled:opacity-40";
const main =
  "h-10 border-primary bg-primary text-[15px] text-primary-foreground hover:brightness-110";
const soft = "text-foreground/70";
const well = "rounded-md bg-well";
const HELP = ["Viel", "Etwas", "Keine"] as const;

function HelpSwitch() {
  const help = useTrainer((s) => s.help);
  return (
    <div className="flex items-center gap-2.5" role="radiogroup" aria-label="Hilfe">
      <span className={soft}>Hilfe</span>
      <span className="flex overflow-hidden rounded-md border border-border">
        {HELP.map((t, i) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={help === i}
            onClick={() => setHelp(i as Help)}
            className={cn(
              "px-2.5 py-1 text-[13px] font-semibold",
              help === i ? "bg-primary text-primary-foreground" : "bg-secondary",
            )}
          >
            {t}
          </button>
        ))}
      </span>
    </div>
  );
}

function Good({ id, note }: { id: string; note: string }) {
  const n = useTrainer((s) => s.good[id] ?? 0);
  return (
    <div className="flex items-center gap-2.5">
      <span className={soft}>Gute Versuche</span>
      <span
        className="flex gap-1.5"
        role="img"
        aria-label={`${Math.min(n, NEEDED_GOOD)} von ${NEEDED_GOOD}`}
      >
        {Array.from({ length: NEEDED_GOOD }, (_, i) => (
          <i
            key={i}
            className={cn(
              "size-3.5 rounded-full",
              i < n ? "bg-vu-green" : "border-[1.5px] border-foreground/35",
            )}
          />
        ))}
      </span>
      <span className={soft}>{note}</span>
    </div>
  );
}

function Num({ n, state }: { n: number; state: "ok" | "now" | "next" }) {
  return (
    <span
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold",
        state === "ok"
          ? "bg-vu-green text-primary-foreground"
          : state === "now"
            ? "bg-hot text-primary-foreground"
            : "border border-foreground/35 text-foreground/70",
      )}
    >
      {state === "ok" ? <Tick className="size-3.5" strokeWidth={3} /> : n}
    </span>
  );
}

// ---- learning path ------------------------------------------------------------------
function Path() {
  const good = useTrainer((s) => s.good);
  const picked = useTrainer((s) => s.id);
  const next = nextLesson(good);
  const l = picked ? lesson(picked) : next;
  const count = LESSONS.filter((x) => isDone(good, x.id)).length;
  const known = LESSONS.filter((x) => isDone(good, x.id) && x.id !== next.id);
  const warm = known[known.length - 1];
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_390px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-3.5">
          <h2 className="text-lg font-bold">Dein Lernweg</h2>
          <span className={soft}>
            {count} von {LESSONS.length} kleinen Übungen geschafft
          </span>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {LEVELS.map((name, i) => {
            const items = LESSONS.filter((x) => x.level === i + 1);
            const built = items.some((x) => x.kind);
            return (
              <section key={name} className="min-w-0">
                <h3 className={cn("px-2 pb-1.5 text-[15px] font-bold", !built && soft)}>
                  {i + 1}. {name}
                </h3>
                <ol className="flex flex-col gap-0.5">
                  {items.map((x, k) => {
                    const state = isDone(good, x.id) ? "ok" : x.id === next.id ? "now" : "next";
                    return (
                      <li key={x.id}>
                        <button
                          type="button"
                          disabled={!x.kind}
                          aria-current={x.id === l.id}
                          onClick={() => selectLesson(x.id)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-[13px]",
                            x.kind ? "hover:bg-accent" : "text-foreground/60",
                            x.id === l.id && "border-border bg-accent font-semibold",
                          )}
                        >
                          <Num n={k + 1} state={state} />
                          <span className="min-w-0 flex-1 truncate">{x.name}</span>
                          {x.kind && state !== "ok" && !!good[x.id] && (
                            <span className="font-mono text-[11px] text-vu-green">
                              {good[x.id]}/{NEEDED_GOOD}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                  {!built && <li className={cn("px-2 pt-1 text-xs", soft)}>Kommt später dazu</li>}
                </ol>
              </section>
            );
          })}
        </div>
        <div className={cn(well, "mt-auto flex items-center gap-3.5 px-3.5 py-2")}>
          <b className="shrink-0">Heute, 15 Minuten</b>
          <Today
            title="Aufwärmen"
            min={3}
            text={warm?.name ?? "Lied anhören, mitzählen"}
            {...(warm ? { go: () => startLesson(warm.id) } : {})}
          />
          <Today title="Üben" min={9} text={next.name} hot go={() => startLesson(next.id)} />
          <Today title="Frei mixen" min={3} text="Was du magst" go={() => openTrainer(false)} />
        </div>
      </div>
      <div className={cn(well, "flex flex-col gap-2.5 px-4 py-3")}>
        <div>
          <span className={soft}>
            {isDone(good, l.id)
              ? "Schon geschafft"
              : l.id === next.id
                ? "Als Nächstes"
                : "Ausgewählt"}
          </span>
          <h3 className="text-[19px] font-bold leading-tight">{l.name}</h3>
        </div>
        <p className="text-sm leading-snug">
          <b>Warum?</b> {l.why}
        </p>
        <p className="text-sm leading-snug">
          <b>Aufgabe:</b> {l.task}
        </p>
        <div className="mt-auto flex flex-col gap-2.5">
          <Good id={l.id} note="" />
          {hasHelp(l) && <HelpSwitch />}
          <button type="button" className={cn(btn, main)} onClick={() => startLesson(l.id)}>
            Übung starten
          </button>
        </div>
      </div>
    </div>
  );
}
const hasHelp = (l: Lesson) => !l.blind && l.kind !== "ear";

function Today(p: { title: string; min: number; text: string; hot?: boolean; go?: () => void }) {
  return (
    <button
      type="button"
      disabled={!p.go}
      onClick={p.go}
      className={cn(
        "min-w-0 flex-1 rounded-r-md border-l-[3px] py-0.5 pl-2.5 text-left enabled:hover:bg-accent",
        p.hot ? "flex-[1.7] border-hot" : "border-foreground/35",
      )}
    >
      <b>{p.title}</b> <span className={cn("font-mono text-xs", soft)}>{p.min} min</span>
      <span className={cn("block truncate", soft)}>{p.text}</span>
    </button>
  );
}

// ---- during the exercise ----------------------------------------------------------------
/** The movement that is due now or next. */
function dueCue(l: Lesson, beat: number) {
  const i = l.cues.findIndex((c, k) => {
    const next = l.cues[k + 1];
    return !next || beat < Math.min(next.at - 4, c.at + (c.len ?? 2));
  });
  const cue = l.cues[i];
  return cue ? { i, cue, left: cue.at - beat } : null;
}

function face(
  s: TrainerState,
  l: Lesson,
): { big: string; under: string; head: string; text: string } {
  if (s.paused)
    return {
      big: "❚❚",
      under: "Pause",
      head: "Kurze Pause",
      text: "Die Musik läuft weiter. Drück auf Weiter, wenn du bereit bist.",
    };
  if (s.phase === "songs")
    return { big: "♫", under: "Lieder", head: "Zuerst die Musik", text: s.missing };
  if (s.phase === "setup") {
    const open = s.done.filter((d) => !d).length;
    const now = l.setup[s.done.indexOf(false)];
    return {
      big: String(open),
      under: open === 1 ? "Schritt noch" : "Schritte noch",
      head: now ? check(now).text : "Alles bereit",
      text:
        s.note ||
        (s.done.some(Boolean) ? "Dann geht es weiter." : "So bereitest du die Übung vor."),
    };
  }
  if (s.phase === "tap")
    return {
      big: String(TAPS - s.taps),
      under: "Mal noch",
      head: "Tippe auf jede „1“",
      text:
        s.note || "Zähl laut mit: 1, 2, 3, 4. Es zählt nur, dass du immer dieselbe Stelle triffst.",
    };
  if (s.phase === "ear")
    return {
      big: String(ROUNDS - s.rounds),
      under: "Fragen noch",
      head: s.note || "Hörst du einen Bass oder zwei?",
      text:
        s.answer !== null ? "Gleich kommt die nächste Frage." : "Lass dir Zeit. Es gibt keine Uhr.",
    };
  if (l.blind || s.help === 2)
    return {
      big: "♪",
      under: "Hör hin",
      head: s.missed ? "Verpasst? Kein Problem." : l.task,
      text: s.note || "Ein neuer Teil beginnt alle 32 Schläge. Vertrau deinen Ohren.",
    };
  const due = dueCue(l, s.beat);
  if (!due) return { big: "", under: "", head: "", text: "" };
  const { cue, left } = due;
  if (left <= 0 && cue.len && s.beat < cue.at + cue.len)
    return {
      big: String(cue.at + cue.len - s.beat),
      under: "Schläge schieben",
      head: cue.title,
      text: "Langsam und gleichmäßig, bis du am Rand ankommst.",
    };
  if (left <= 0) return { big: "0", under: "Jetzt!", head: "Jetzt!", text: cue.step };
  return {
    big: String(left),
    under: left === 1 ? "Schlag noch" : "Schläge noch",
    head: s.missed ? "Verpasst? Kein Problem." : cue.title,
    text: s.note || cue.text,
  };
}

function Live() {
  const s = useTrainer();
  const l = lesson(s.id);
  const f = face(s, l);
  const steps = [...l.setup.map((id) => check(id).text), ...l.cues.map((c) => c.step)];
  if (l.kind === "tap") steps.push(`${TAPS} Mal auf die „1“ tippen`);
  if (l.kind === "ear") steps.push(`${ROUNDS} Fragen beantworten`);
  const quiet = (l.blind || s.help === 2) && s.phase === "count";
  const now =
    s.phase === "songs"
      ? -1
      : s.phase === "setup"
        ? s.done.indexOf(false)
        : l.setup.length + (quiet ? 0 : (dueCue(l, s.beat)?.i ?? 0));
  const from = Math.max(0, Math.min(now - 1, steps.length - 4));
  const showBeats = (s.phase === "count" && !quiet) || (s.phase === "tap" && s.help === 0);
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={toPath}
          aria-label="Zurück zum Lernweg"
          title="Zurück zum Lernweg"
          className={cn(btn, "h-7 px-1.5")}
        >
          <ArrowLeft className="size-4" />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-base font-bold">{l.name}</h2>
        {hasHelp(l) && <HelpSwitch />}
      </div>

      <div
        className={cn(
          well,
          "grid shrink-0 grid-cols-[108px_1fr] items-center gap-x-4 gap-y-2 px-3.5 py-2",
        )}
      >
        <div className="text-center">
          <div
            data-testid="trainer-count"
            className="font-mono text-[42px] font-bold leading-none text-hot"
          >
            {f.big}
          </div>
          <div className={cn("mt-1", soft)}>{f.under}</div>
        </div>
        <div className="min-h-[62px]" aria-live="polite">
          <p className="text-[17px] font-bold leading-tight">{f.head}</p>
          <p className="mt-1 text-sm leading-snug">{f.text}</p>
        </div>
        {showBeats && (
          <div className="col-span-2 flex gap-[3px]" aria-hidden>
            {Array.from({ length: 32 }, (_, i) => (
              <i
                key={i}
                className={cn(
                  "h-2 flex-1 rounded-[2px]",
                  i && i % 4 === 0 && "ml-[5px]",
                  i === s.block ? "bg-foreground" : i < s.block ? "bg-hot" : "bg-secondary",
                )}
              />
            ))}
          </div>
        )}
      </div>

      {s.phase === "tap" ? (
        <button
          type="button"
          autoFocus
          className={cn(
            btn,
            "h-auto min-h-16 flex-1 border-hot text-2xl font-bold active:bg-hot active:text-primary-foreground",
          )}
          onPointerDown={tapOne}
          onKeyDown={(e) => {
            if (e.repeat || (e.key !== " " && e.key !== "Enter")) return;
            e.preventDefault();
            tapOne();
          }}
        >
          Eins!
          <span className={cn("ml-3 text-[13px] font-normal", soft)}>Maus oder Leertaste</span>
        </button>
      ) : s.phase === "ear" ? (
        <div className="grid min-h-16 flex-1 grid-cols-2 gap-2">
          {[false, true].map((two) => (
            <button
              key={String(two)}
              type="button"
              disabled={s.answer !== null || s.paused}
              onClick={() => answerBass(two)}
              className={cn(btn, "h-auto text-lg")}
            >
              {two ? "Zwei Bässe" : "Ein Bass"}
            </button>
          ))}
        </div>
      ) : (
        <ol className="flex flex-col gap-px" aria-label="Schritte">
          {steps.slice(from, from + 4).map((t, k) => {
            const i = from + k;
            const state =
              i < l.setup.length && s.phase !== "songs"
                ? s.phase !== "setup" || s.done[i]
                  ? "ok"
                  : i === now
                    ? "now"
                    : "next"
                : i < now
                  ? "ok"
                  : i === now
                    ? "now"
                    : "next";
            return (
              <li
                key={t}
                aria-current={state === "now" ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-[3px] text-[13px]",
                  state === "now" && "bg-accent font-semibold",
                  state === "next" && soft,
                )}
              >
                <Num n={i + 1} state={state} />
                {t}
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-auto flex shrink-0 items-center gap-2">
        {s.phase === "songs" ? (
          <button type="button" className={cn(btn, main)} onClick={() => void loadSongs()}>
            Passende Lieder laden
          </button>
        ) : (
          <button type="button" className={btn} onClick={easier}>
            Leichter machen
          </button>
        )}
        <button type="button" className={btn} onClick={togglePause}>
          {s.paused ? "Weiter" : "Pause"}
        </button>
        <span className="ml-auto text-xs">
          <Good id={l.id} note="" />
        </span>
      </div>
    </div>
  );
}

/** Yellow frames around the controls that are needed next. */
export function TrainerHints() {
  const hints = useTrainer((s): readonly Hint[] => {
    if (s.paused || s.phase === "songs" || s.phase === "tap" || s.phase === "ear") return NONE;
    const l = lesson(s.id);
    if (s.phase === "setup") {
      const id = l.setup[s.done.indexOf(false)];
      return id ? check(id).hints : NONE;
    }
    if (l.blind || s.help > 0) return NONE;
    return dueCue(l, s.beat)?.cue.hints ?? NONE;
  });
  const [boxes, setBoxes] = useState<{ r: DOMRect; label: string }[]>([]);
  useEffect(() => {
    const place = () =>
      setBoxes(
        hints.flatMap(([ctl, label]) => {
          const el = document.querySelector(`[data-ctl="${ctl}"]`);
          return el ? [{ r: el.getBoundingClientRect(), label }] : [];
        }),
      );
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [hints]);
  return createPortal(
    boxes.map(({ r, label }, i) => (
      <div
        key={hints[i]?.[0] ?? i}
        data-hint={hints[i]?.[0]}
        className="pointer-events-none fixed z-30 rounded-xl border-[3px] border-hot shadow-[0_0_14px_var(--hot)]"
        style={{ left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12 }}
      >
        {label !== "PLAY" && label !== "SYNC" && (
          <b className="absolute left-1/2 top-full -translate-x-1/2 -translate-y-0.5 whitespace-nowrap rounded bg-hot px-1.5 text-xs leading-[17px] text-primary-foreground">
            {label}
          </b>
        )}
      </div>
    )),
    document.body,
  );
}
const NONE: readonly Hint[] = [];

// ---- result -----------------------------------------------------------------------------
function Picture({ view }: { view: View }) {
  if (view.type === "bars") {
    const w = view.to - view.from;
    const x = (b: number) => `${(Math.max(0, Math.min(w, b - view.from)) / w) * 100}%`;
    const wide = (a: number, b: number) =>
      `${((Math.min(view.to, b) - Math.max(view.from, a)) / w) * 100}%`;
    const bars = Array.from({ length: Math.floor(w / 4) }, (_, i) => view.from + i * 4);
    return (
      <div className="grid h-[150px] shrink-0 grid-cols-[52px_1fr] gap-x-2.5">
        <div className="flex flex-col gap-1.5 pt-5">
          {view.rows.map((r) => (
            <b key={r.label} className="flex flex-1 items-center">
              {r.label}
            </b>
          ))}
          {view.box && <span className="h-5" />}
        </div>
        <div className="relative flex flex-col gap-1.5 pt-5">
          {bars.map((b, i) => (
            <span
              key={b}
              className={cn("absolute top-0 font-mono text-xs", soft)}
              style={{ left: x(b) }}
            >
              {view.marks.includes(b) ? "Einsatz" : `Takt ${i + 1}`}
            </span>
          ))}
          {view.rows.map((r) => (
            <div
              key={r.label}
              className={cn(
                well,
                "relative flex-1 overflow-hidden",
                r.deck === "A" ? "deck-a" : "deck-b",
              )}
            >
              {r.spans.map(([a, b]) => (
                <div
                  key={a}
                  className="absolute inset-y-[3px] rounded bg-deck"
                  style={{ left: x(a), width: wide(a, b) }}
                />
              ))}
            </div>
          ))}
          {view.box && <span className="h-5 shrink-0" />}
          {view.marks.map((m) => (
            <div
              key={m}
              className="absolute bottom-5 top-4 border-l-2 border-foreground"
              style={{ left: x(m) }}
            />
          ))}
          {view.box && (
            <div
              className="absolute bottom-5 top-[18px] rounded-md border-2 border-dashed border-hot"
              style={{ left: x(view.box.from), width: wide(view.box.from, view.box.to) }}
            >
              <span className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap font-bold text-hot">
                {view.box.text}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
  if (view.type === "curve") {
    const line = (pts: [number, number][]) =>
      pts
        .map(([b, v]) => `${((b - view.from) / (view.to - view.from)) * 400},${96 - v * 92}`)
        .join(" ");
    return (
      <div className="flex h-[150px] shrink-0 flex-col gap-1">
        <svg
          viewBox="0 0 400 100"
          preserveAspectRatio="none"
          className={cn(well, "min-h-0 w-full flex-1")}
          role="img"
          aria-label="Weg des Crossfaders"
        >
          <polyline
            points={line(view.ideal)}
            className="fill-none stroke-vu-green"
            strokeWidth="2"
            strokeDasharray="6 5"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={line(view.points)}
            className="fill-none stroke-primary"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className={cn("flex gap-4 text-xs", soft)}>
          <Key className="border-primary" text="Dein Crossfader" />
          <Key className="border-dashed border-vu-green" text="Ganz gleichmäßig" />
        </div>
      </div>
    );
  }
  if (view.type === "dots") {
    const x = (ms: number) => `${50 + (ms / view.max) * 48}%`;
    const missed = view.dots.filter((d) => d === null).length;
    return (
      <div className="flex h-[150px] shrink-0 flex-col gap-1">
        <div className={cn(well, "relative min-h-0 flex-1 overflow-hidden")}>
          <div
            className="absolute inset-y-0 bg-vu-green/20"
            style={{ left: x(-view.goal), right: `calc(100% - ${x(view.goal)})` }}
          />
          <div className="absolute inset-y-0 left-1/2 border-l-2 border-vu-green" />
          {view.dots.map((d, i) =>
            d === null ? null : (
              <i
                key={i}
                className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-well bg-primary"
                style={{ left: x(d), top: `${((i + 1) / (view.dots.length + 1)) * 100}%` }}
              />
            ),
          )}
        </div>
        <div className={cn("flex justify-between text-xs", soft)}>
          <span>zu früh</span>
          <span>{missed ? `${missed} auf einem anderen Schlag` : "genau auf dem Schlag"}</span>
          <span>zu spät</span>
        </div>
      </div>
    );
  }
  return (
    <div className="grid h-[150px] shrink-0 grid-cols-4 gap-2">
      {view.rounds.map((ok, i) => (
        <div
          key={i}
          className={cn(
            well,
            "flex items-center justify-center gap-2 font-bold",
            ok ? "text-vu-green" : soft,
          )}
        >
          {i + 1}. {ok ? "Richtig" : "Daneben"}
        </div>
      ))}
    </div>
  );
}

const Key = ({ className, text }: { className: string; text: string }) => (
  <span className="flex items-center gap-2">
    <i className={cn("w-6 border-t-2", className)} />
    {text}
  </span>
);

/** The last five tries, always compared with your own only. */
function History({ l, goal }: { l: Lesson; goal: number }) {
  const all = useTrainer((s) => s.tries[l.id]) ?? [];
  const last = all.slice(-5);
  const top = Math.max(goal * 1.5, ...last.map((t) => t.v));
  const first = last[0];
  const now = last[last.length - 1];
  const better = last.length > 2 && !!first && !!now && now.v < first.v * 0.9;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-base font-bold">
        {better ? "Du wirst immer besser" : "Deine letzten Versuche"}
      </h3>
      <span className={soft}>{l.measure}</span>
      <div className={cn(well, "min-h-0 flex-1 px-4 pb-7 pt-6")}>
        <div className="relative grid h-full grid-cols-5 items-end gap-4">
          {last.map((t, i) => {
            const cur = i === last.length - 1;
            return (
              <div
                key={i}
                className={cn(
                  "relative min-h-[3px] rounded-t",
                  cur ? "bg-primary" : "bg-foreground/30",
                )}
                style={{ height: `${(t.v / top) * 100}%` }}
              >
                <span
                  className={cn(
                    "absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap pb-0.5 font-mono text-xs",
                    cur && "font-bold",
                  )}
                >
                  {fmt(t.v, l.unit)}
                </span>
                <span
                  className={cn(
                    "absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap pt-1 text-xs",
                    soft,
                  )}
                >
                  {cur ? "Jetzt" : `Nr. ${all.length - last.length + i + 1}`}
                </span>
              </div>
            );
          })}
          <div
            className="absolute inset-x-0 border-t-2 border-dashed border-vu-green"
            style={{ bottom: `${(goal / top) * 100}%` }}
          />
        </div>
      </div>
      <div className={cn("text-xs", soft)}>
        <Key className="border-dashed border-vu-green" text={`Ziel: unter ${fmt(goal, l.unit)}`} />
      </div>
    </div>
  );
}

function ResultView() {
  const s = useTrainer();
  const r = s.result;
  const l = lesson(s.id);
  if (!r) return null;
  const tries = s.tries[l.id] ?? [];
  const weak = tries.length >= 2 && !tries[tries.length - 1]!.ok && !tries[tries.length - 2]!.ok;
  const next = nextLesson(s.good);
  const again = (relaxed: boolean) => () => startLesson(l.id, relaxed);
  const buttons: [string, () => void][] = [];
  if (r.done && next.id !== l.id)
    buttons.push([`Weiter: ${next.name}`, () => startLesson(next.id, false)]);
  if (r.lessHelp)
    buttons.push([
      "Nochmal, mit weniger Hilfe",
      () => {
        setHelp((s.help + 1) as Help);
        startLesson(l.id);
      },
    ]);
  if (weak && !s.relaxed)
    buttons.push([
      l.unit === "s" ? "Nochmal, mit mehr Zeit" : "Nochmal, mit leichterem Ziel",
      again(true),
    ]);
  if (buttons.length < 2) buttons.push(["Nochmal", again(s.relaxed)]);
  if (!r.ok && l.easier)
    buttons.push([`Kleiner: ${lesson(l.easier).name}`, () => startLesson(l.easier!, false)]);
  const [first, ...rest] = buttons;
  return (
    <div className="grid h-full grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_380px] gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-base font-bold">Dieser Versuch</h2>
        <Picture view={r.view} />
        <div className="mt-auto grid grid-cols-3 gap-1.5">
          {r.chips.map((c) => (
            <div key={c.label} className={cn(well, "px-2.5 py-1.5")}>
              <span className={cn("font-bold", c.ok ? "text-vu-green" : "text-hot")}>
                {c.ok ? "✓" : "→"}
              </span>{" "}
              <span className={soft}>{c.label}</span>
              <div className="truncate text-sm font-bold">{c.text}</div>
            </div>
          ))}
        </div>
      </div>
      <History l={l} goal={r.goal} />
      <div className="flex min-h-0 flex-col gap-2.5">
        <p className="text-xl font-bold leading-tight" role="status">
          {r.head}
        </p>
        <p className={cn(well, "px-3.5 py-2.5 text-sm leading-snug")}>
          <b>{r.ok ? "Tipp:" : "Nur eine Sache:"}</b> {r.tip}
        </p>
        {r.one !== undefined && (
          <button type="button" className={btn} onClick={moveOne}>
            Hier ist die „1“ (für dieses Lied merken)
          </button>
        )}
        <Good id={l.id} note={r.done ? "geschafft" : "bleiben erhalten"} />
        <div className="mt-auto flex flex-col gap-2">
          {first && (
            <button type="button" className={cn(btn, main)} onClick={first[1]}>
              {first[0]}
            </button>
          )}
          <div className="flex gap-2">
            {rest.slice(0, 2).map(([t, go]) => (
              <button key={t} type="button" className={cn(btn, "min-w-0 flex-1 px-2")} onClick={go}>
                <span className="truncate">{t}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" className={cn(btn, "flex-1")} onClick={toPath}>
              Lernweg
            </button>
            <button type="button" className={cn(btn, "flex-[1.6]")} onClick={enough}>
              Für heute reicht es
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const STAGES: Record<TrainerState["stage"], () => ReactNode> = {
  path: Path,
  live: Live,
  result: ResultView,
};

export function TrainerPanel() {
  const stage = useTrainer((s) => s.stage);
  const Stage = STAGES[stage];
  return (
    <section
      aria-label="Trainer"
      className={cn(
        "min-h-0 rounded-xl border bg-card text-[13px] leading-snug shadow-panel",
        stage === "live"
          ? "w-[560px] shrink-0 border-hot px-3.5 py-2.5"
          : "min-w-0 flex-1 border-transparent p-3.5",
      )}
    >
      <Stage />
    </section>
  );
}
