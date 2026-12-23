import * as D from "@radix-ui/react-dialog";
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Download,
  FlaskConical,
  Lightbulb,
  RotateCcw,
  Save,
  SkipForward,
  Sparkles,
  Usb,
  X,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { hasMidi } from "@/audio/engine";
import { ctlLabel } from "@/controls/defs";
import { modes, PAD_LOOPS } from "@/controls/modes";
import { cn } from "@/lib/utils";
import { setMidiInput } from "@/midi/midi";
import { keyText, ledKeys, NEEDED, seek, summary, type Step } from "@/midi/wizard";
import {
  answerLed,
  back,
  chooseTemplate,
  closeWizard,
  endDemo,
  exportWizard,
  missingState,
  redo,
  resolveConflict,
  retry,
  runLedTest,
  saveWizard,
  skip,
  startTest,
  startWizard,
  stopTest,
  TEMPLATES,
  toLed,
  toSummary,
  useWizard,
} from "@/midi/wizardRun";
import { useStore } from "@/store";
import { useFitScreen } from "./fit";
import { Pick } from "./Pick";

/** The wizard is laid out for this size and scaled to the window. */
const WIZ_BASE = { w: 1200, h: 760 };

const btn =
  "flex h-11 items-center justify-center gap-2 rounded-md border border-border bg-secondary px-4 text-sm font-semibold shadow-key transition-colors hover:border-primary disabled:opacity-40";
const primary = "border-primary bg-primary text-primary-foreground hover:brightness-110";

const X_TEXT = { left: "links", center: "Mitte", right: "rechts" } as const;
const Y_TEXT = { top: "oben", middle: "Mitte", bottom: "unten" } as const;
const X_POS = { left: 60, center: 160, right: 260 } as const;
const Y_POS = { top: 34, middle: 70, bottom: 106 } as const;

/** Rough picture of a 2-deck controller with a marker where the element sits. */
function Where({ step }: { step: Step }) {
  const cx = X_POS[step.x];
  const cy = Y_POS[step.y];
  return (
    <figure className="flex flex-col items-center gap-2">
      <svg
        viewBox="0 0 320 140"
        className="w-full max-w-md"
        role="img"
        aria-label={`Lage: ${X_TEXT[step.x]}, ${Y_TEXT[step.y]}`}
      >
        <rect
          x="2"
          y="2"
          width="316"
          height="136"
          rx="10"
          className="fill-chassis stroke-border"
          strokeWidth="2"
        />
        <rect
          x="10"
          y="10"
          width="100"
          height="120"
          rx="6"
          className="fill-card stroke-deck-a"
          strokeWidth="1.5"
        />
        <rect
          x="118"
          y="10"
          width="84"
          height="120"
          rx="6"
          className="fill-card stroke-border"
          strokeWidth="1.5"
        />
        <rect
          x="210"
          y="10"
          width="100"
          height="120"
          rx="6"
          className="fill-card stroke-deck-b"
          strokeWidth="1.5"
        />
        <circle cx="60" cy="48" r="26" className="fill-well stroke-deck-a" strokeWidth="1" />
        <circle cx="260" cy="48" r="26" className="fill-well stroke-deck-b" strokeWidth="1" />
        <rect x="132" y="112" width="56" height="6" rx="3" className="fill-well" />
        <text x="60" y="126" textAnchor="middle" className="fill-deck-a text-[9px] font-bold">
          DECK A
        </text>
        <text
          x="160"
          y="24"
          textAnchor="middle"
          className="fill-muted-foreground text-[9px] font-bold"
        >
          MIXER
        </text>
        <text x="260" y="126" textAnchor="middle" className="fill-deck-b text-[9px] font-bold">
          DECK B
        </text>
        <circle
          cx={cx}
          cy={cy}
          r="15"
          className="animate-ping fill-hot/40"
          style={{ transformOrigin: `${cx}px ${cy}px` }}
        />
        <circle cx={cx} cy={cy} r="8" className="fill-hot stroke-background" strokeWidth="2" />
      </svg>
      <figcaption className="text-sm text-muted-foreground">
        Ungefähre Lage:{" "}
        <span className="font-semibold text-foreground">
          {X_TEXT[step.x]}, {Y_TEXT[step.y]}
        </span>
      </figcaption>
    </figure>
  );
}

function Notice({ tone, children }: { tone: "info" | "warn" | "ok"; children: ReactNode }) {
  const Icon = tone === "ok" ? Check : tone === "warn" ? CircleAlert : Lightbulb;
  return (
    <div
      role={tone === "warn" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-base",
        tone === "ok" && "border-vu-green bg-vu-green/10",
        tone === "warn" && "border-cue bg-cue/10",
        tone === "info" && "border-border bg-card",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-5 shrink-0",
          tone === "ok" && "text-vu-green",
          tone === "warn" && "text-cue",
        )}
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** "Demo-Modus beenden" with what happened; shown before the steps and in the LED test. */
function DemoExit() {
  const demo = useWizard((s) => s.demo);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btn} onClick={endDemo}>
          <Sparkles className="size-4" /> Demo-Modus beenden
        </button>
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          Laufen die Lichter am Controller von selbst? Dann ist er im Demo-Modus. Numark-Controller
          beenden ihn beim Anstecken automatisch – hier kannst du es von Hand auslösen.
        </p>
      </div>
      {demo &&
        (!demo.sysex ? (
          <Notice tone="warn">
            Der dafür nötige MIDI-Befehl (SysEx) ist nicht erlaubt. In der Desktop-App ist er
            freigegeben; im Browser die MIDI-Berechtigung der Seite auf „Zulassen“ stellen und neu
            laden.
          </Notice>
        ) : demo.outs === 0 ? (
          <Notice tone="warn">Es wurde kein MIDI-Ausgang zum Controller gefunden.</Notice>
        ) : (
          <Notice tone="ok">
            Befehl gesendet. Hören die Lichter auf zu laufen, hat es geklappt – sonst unterstützt
            dieser Controller den Befehl nicht.
          </Notice>
        ))}
    </div>
  );
}

function Setup() {
  const tpl = useWizard((s) => s.tpl);
  const resume = useWizard((s) => s.resume);
  const midiIn = useStore((s) => s.midiIn);
  const inputs = useStore((s) => s.midiInputs);
  const doneCount = resume ? Object.keys(resume.st.results).length : 0;
  const at = resume ? Math.min(resume.st.index + 1, tpl.steps.length) : 0;
  const missing = missingState(tpl)?.todo?.length ?? null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-5">
      <p className="text-lg text-muted-foreground">
        Der Assistent geht mit dir jedes Bedienelement deines Controllers einzeln durch. Du drückst
        oder bewegst es – die App merkt sich, was es tun soll.
      </p>
      <label className="flex flex-col gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Vorlage
        <Pick
          label="Vorlage"
          value={tpl.id}
          onChange={chooseTemplate}
          options={TEMPLATES.map((t) => ({ value: t.id, label: t.name }))}
          className="h-12 text-base normal-case tracking-normal text-foreground"
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        MIDI-Eingang
        <Pick
          label="MIDI-Eingang im Assistenten"
          value={midiIn}
          onChange={setMidiInput}
          options={[
            { value: "*", label: "Alle MIDI-Eingänge" },
            ...inputs.map((i) => ({ value: i.id, label: i.label })),
          ]}
          className="h-12 text-base normal-case tracking-normal text-foreground"
        />
      </label>
      <Notice tone="info">
        <span className="flex items-center gap-2">
          <Usb className="size-5 shrink-0" /> Controller per USB verbinden (nicht Bluetooth).
        </span>
      </Notice>
      {!hasMidi ? (
        <Notice tone="warn">
          Dieser Browser unterstützt keine MIDI-Controller. Bitte Chrome oder Edge verwenden.
        </Notice>
      ) : (
        !inputs.length && (
          <Notice tone="warn">
            Noch kein Controller erkannt. Stecke ihn per USB an – er erscheint dann von selbst in
            der Liste.
          </Notice>
        )
      )}
      <DemoExit />
      <p className="text-base text-muted-foreground">
        {tpl.steps.length} Schritte. Du kannst jederzeit abbrechen und später fortsetzen.
      </p>
      {missing !== null && (
        <Notice tone="info">
          Diese Vorlage ist schon größtenteils belegt.{" "}
          {missing > 0
            ? `Es fehlen noch ${missing} Elemente – du kannst nur diese einrichten.`
            : "Es fehlt nichts mehr."}
        </Notice>
      )}
      <div className="flex flex-wrap gap-3">
        {resume && (
          <button
            type="button"
            className={cn(btn, primary, "h-14 px-6 text-base")}
            onClick={() => startWizard("resume")}
          >
            {resume.stage === "steps"
              ? `Fortsetzen bei Schritt ${at} von ${tpl.steps.length}`
              : "Fortsetzen (Zusammenfassung)"}
          </button>
        )}
        {!!missing && (
          <button
            type="button"
            className={cn(btn, !resume && primary, "h-14 px-6 text-base")}
            onClick={() => startWizard("missing")}
          >
            Nur fehlende Elemente einrichten ({missing})
          </button>
        )}
        <button
          type="button"
          className={cn(btn, !resume && !missing && primary, "h-14 px-6 text-base")}
          onClick={() => startWizard("new")}
        >
          {resume ? "Neu beginnen" : missing !== null ? "Alles neu einrichten" : "Los geht’s"}
        </button>
        {resume && (
          <p className="w-full text-sm text-muted-foreground">
            Gespeicherter Zwischenstand: {doneCount} Schritte erledigt.
          </p>
        )}
      </div>
    </div>
  );
}

function Steps() {
  const tpl = useWizard((s) => s.tpl);
  const st = useWizard((s) => s.st);
  const live = useWizard((s) => s.live);
  const got = useWizard((s) => s.got);
  const flash = useWizard((s) => s.flash);
  const conflict = useWizard((s) => s.conflict);
  const same = useWizard((s) => s.same);
  const quiet = useWizard((s) => s.quiet);
  const step = tpl.steps[st.index];
  if (!step) return null;
  // "Only missing elements" counts within the open steps.
  const inTodo = st.todo?.indexOf(step.id) ?? -1;
  const total = inTodo >= 0 ? (st.todo?.length ?? 0) : tpl.steps.length;
  const pos = inTodo >= 0 ? inTodo + 1 : st.index + 1;
  const isFirst = seek(st, tpl.steps, st.index, -1) === st.index;
  const res = st.results[step.id];
  const allSeen = tpl.steps.every((s) => st.results[s.id]);
  const moving = step.kind === "axis" || step.kind === "encoder";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 py-4">
      <div>
        <div className="flex items-baseline justify-between text-base">
          <span className="font-semibold">
            Schritt {pos} von {total}
            {inTodo >= 0 && (
              <span className="ml-2 font-normal text-muted-foreground">
                (nur fehlende Elemente)
              </span>
            )}
          </span>
          <span className="text-muted-foreground">{step.element}</span>
        </div>
        <div
          role="progressbar"
          aria-label="Fortschritt"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={pos}
          className="mt-2 h-2 overflow-hidden rounded-full bg-well"
        >
          <div
            className="h-full bg-primary transition-[width]"
            style={{ width: `${(pos / total) * 100}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-center gap-8">
        <div className="flex flex-col gap-4">
          {step.shift && (
            <span className="w-fit rounded bg-hot px-2.5 py-1 text-sm font-bold tracking-widest text-primary-foreground">
              SHIFT GEDRÜCKT HALTEN
            </span>
          )}
          <h3 className="text-4xl font-bold leading-tight">{step.text}</h3>
          <p className="text-lg text-muted-foreground">
            Funktion in der App: <span className="text-foreground">{step.fn}</span>
          </p>
        </div>
        <Where step={step} />
      </div>

      <div className="rounded-lg bg-well px-4 py-3 font-mono text-lg" aria-live="polite">
        <span className="mr-3 text-sm uppercase tracking-widest text-muted-foreground">
          Empfangen
        </span>
        <span data-testid="wizard-live">{live || "Warte auf ein Signal vom Controller …"}</span>
        {moving && got > 0 && !flash && (
          <span className="ml-3 text-sm text-muted-foreground">
            ({got} von {NEEDED} Werten – weiter bewegen)
          </span>
        )}
      </div>

      <div className="min-h-[92px]">
        {flash ? (
          <Notice tone="ok">
            <strong>Zugewiesen.</strong>{" "}
            {res?.note === "shared"
              ? "Die Pads senden in jedem Modus dieselben Tasten – die App schaltet den Pad-Modus selbst um."
              : res?.key
                ? keyText(res.key)
                : ""}
            {same === "used" && (
              <p className="mt-1">
                Diese Taste sendet mit SHIFT dasselbe wie ohne – App-SHIFT-Ebene wird verwendet.
              </p>
            )}
          </Notice>
        ) : conflict ? (
          <Notice tone="warn">
            <p>
              <strong>{keyText(conflict.key)}</strong> gehört schon zu „{ctlLabel(conflict.ctl)}“.
              Überschreiben?
            </p>
            <div className="mt-3 flex gap-3">
              <button
                type="button"
                className={cn(btn, primary)}
                onClick={() => resolveConflict(true)}
              >
                Ja, überschreiben
              </button>
              <button type="button" className={btn} onClick={() => resolveConflict(false)}>
                Nein, anderes Element
              </button>
            </div>
          </Notice>
        ) : same === "wait" ? (
          <Notice tone="info">
            Diese Taste ist ohne SHIFT schon belegt. Ich warte noch kurz, ob der Controller mit
            SHIFT etwas Eigenes sendet – SHIFT einfach weiter halten.
          </Notice>
        ) : step.skipHint && !res ? (
          <Notice tone="warn">
            <p>
              <strong>Überspringen empfohlen.</strong> {step.skipHint}
            </p>
            <button type="button" className={cn(btn, primary, "mt-3")} onClick={skip}>
              <SkipForward className="size-4" /> Überspringen (empfohlen)
            </button>
          </Notice>
        ) : quiet ? (
          <Notice tone="warn">
            <p>Dieser Regler sendet anscheinend nichts an den PC – überspringen?</p>
            <button type="button" className={cn(btn, "mt-3")} onClick={skip}>
              Ja, überspringen
            </button>
          </Notice>
        ) : res ? (
          <Notice tone="info">
            {res.status === "skipped"
              ? "Dieser Schritt wurde übersprungen."
              : `Bereits zugewiesen${res.key ? `: ${keyText(res.key)}` : ""}.`}{" "}
            Element erneut betätigen, um ihn neu zu belegen.
          </Notice>
        ) : step.hardware ? (
          <Notice tone="info">
            Dieser Regler arbeitet vermutlich direkt im Gerät und sendet nichts an den PC. Dann
            einfach überspringen.
          </Notice>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" className={btn} onClick={back} disabled={isFirst}>
          <ChevronLeft className="size-4" /> Zurück
        </button>
        <button type="button" className={btn} onClick={retry}>
          <RotateCcw className="size-4" /> Nochmal
        </button>
        <button type="button" className={btn} onClick={skip}>
          <SkipForward className="size-4" /> Überspringen
        </button>
        {(allSeen || !!st.todo) && (
          <button type="button" className={cn(btn, "ml-auto")} onClick={toSummary}>
            Zur Zusammenfassung
          </button>
        )}
      </div>
    </div>
  );
}

function LedTest() {
  const st = useWizard((s) => s.st);
  const running = useWizard((s) => s.ledRunning);
  const done = useWizard((s) => s.ledDone);
  const outs = useWizard((s) => s.ledOuts);
  const total = ledKeys(st.map).length;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-5">
      <h3 className="text-4xl font-bold">LED-Test</h3>
      <p className="text-lg text-muted-foreground">
        Die App lässt jetzt alle {total} belegten Tasten nacheinander kurz aufleuchten. Schau dabei
        auf den Controller.
      </p>
      {running ? (
        <Notice tone="info">
          Taste {Math.min(done + 1, total)} von {total} leuchtet …
        </Notice>
      ) : outs === null ? (
        <button
          type="button"
          className={cn(btn, primary, "h-14 w-fit px-6 text-base")}
          onClick={() => void runLedTest()}
        >
          LED-Test starten
        </button>
      ) : (
        <>
          {outs === 0 && (
            <Notice tone="warn">
              Es wurde kein MIDI-Ausgang zum Controller gefunden – die Tasten konnten nicht
              angesteuert werden.
            </Notice>
          )}
          <p className="text-2xl font-semibold">Haben die Tasten geleuchtet?</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={cn(btn, primary, "h-14 px-8 text-base")}
              onClick={() => answerLed(true)}
            >
              Ja
            </button>
            <button
              type="button"
              className={cn(btn, "h-14 px-8 text-base")}
              onClick={() => answerLed(false)}
            >
              Nein
            </button>
            <button
              type="button"
              className={cn(btn, "h-14 px-6 text-base")}
              onClick={() => void runLedTest()}
            >
              <RotateCcw className="size-4" /> Nochmal testen
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            Bei „Nein“ schaltet die App die LED-Rückmeldung für diesen Controller aus.
          </p>
        </>
      )}
      {!running && <DemoExit />}
      <button type="button" className={cn(btn, "w-fit")} onClick={back} disabled={running}>
        <ChevronLeft className="size-4" /> Zurück zu den Schritten
      </button>
    </div>
  );
}

const STATUS = {
  done: { text: "belegt", cls: "bg-vu-green/15 text-vu-green" },
  skipped: { text: "übersprungen", cls: "bg-cue/15 text-cue" },
  open: { text: "offen", cls: "bg-muted text-muted-foreground" },
} as const;

function Summary() {
  const tpl = useWizard((s) => s.tpl);
  const st = useWizard((s) => s.st);
  const saved = useWizard((s) => s.saved);
  const rows = summary(st, tpl.steps);
  const n = (s: keyof typeof STATUS) => rows.filter((r) => r.status === s).length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-3xl font-bold">Zusammenfassung</h3>
          <p className="mt-1 text-base text-muted-foreground">
            {n("done")} belegt · {n("skipped")} übersprungen
            {n("open") ? ` · ${n("open")} offen` : ""} · LED-Rückmeldung:{" "}
            {st.ledFeedback === false ? "aus" : st.ledFeedback ? "an" : "nicht getestet"}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={btn} onClick={startTest}>
            <FlaskConical className="size-4" /> Testmodus
          </button>
          <button type="button" className={cn(btn, primary)} onClick={saveWizard}>
            {saved ? <Check className="size-4" /> : <Save className="size-4" />}{" "}
            {saved ? "Gespeichert" : "Speichern"}
          </button>
          <button type="button" className={btn} onClick={exportWizard}>
            <Download className="size-4" /> Als Datei exportieren
          </button>
          {ledKeys(st.map).length > 0 && (
            <button type="button" className={btn} onClick={toLed}>
              <Lightbulb className="size-4" /> LED-Test
            </button>
          )}
        </div>
      </div>
      {saved && (
        <Notice tone="ok">
          Die Belegung ist jetzt aktiv und bleibt auf diesem Gerät gespeichert.
        </Notice>
      )}
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-card text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">Nr.</th>
              <th className="px-3 py-2 font-semibold">Element</th>
              <th className="px-3 py-2 font-semibold">MIDI</th>
              <th className="px-3 py-2 font-semibold">Funktion</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={r.step.id}
                data-status={r.status}
                className={cn(
                  "border-t border-border/60",
                  r.status !== "done" && "text-muted-foreground",
                )}
              >
                <td className="px-3 py-1.5 font-mono tabular-nums">{i + 1}</td>
                <td className="px-3 py-1.5 font-semibold">
                  {r.step.element}
                  {r.step.pad || /^[AB]\./.test(r.step.ctl ?? r.step.id.replace(/^shift\./, "")) ? (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      {r.step.x === "left" ? "· Deck A" : r.step.x === "right" ? "· Deck B" : ""}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-1.5 font-mono">{r.midi}</td>
                <td className="px-3 py-1.5">{r.fn}</td>
                <td className="px-3 py-1.5">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-xs font-semibold",
                      STATUS[r.status].cls,
                    )}
                  >
                    {STATUS[r.status].text}
                  </span>
                </td>
                <td className="px-3 py-1.5 text-right">
                  <button
                    type="button"
                    className="rounded border border-border px-2 py-0.5 text-xs font-semibold hover:border-primary"
                    aria-label={`Schritt ${i + 1} neu belegen`}
                    onClick={() => redo(i)}
                  >
                    Neu belegen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Which on-screen controls show a target that has no element of its own. */
function screenTargets(ctl: string): string[] {
  if (ctl === "fadefx") return ["A.echo", "B.echo"];
  if (ctl === "vinyl") return ["A.jog", "B.jog"];
  const [dk, k = ""] = ctl.split(".");
  if (dk !== "A" && dk !== "B") return [ctl];
  const n = Number(k.slice(-1));
  if (/^hcdel\d$/.test(k)) return [`${dk}.hc${n}`];
  if (/^pad\d$/.test(k))
    return [`${dk}.${modes[dk].padMode === "hotcue" ? `hc${n}` : (PAD_LOOPS[n - 1] ?? "loopoff")}`];
  if (k === "echoToggle") return [`${dk}.echo`];
  if (k === "jogTouch" || k === "vinyl") return [`${dk}.jog`];
  if (k === "acapella") return [`${dk}.lo`, `${dk}.mid`];
  if (k === "instru") return [`${dk}.mid`];
  if (k === "stutter") return [`${dk}.play`];
  if (k === "filter" && modes.filterLow) return [`${dk}.lo`];
  return [ctl];
}

/** Test mode: the dialog steps aside, every controller movement lights up its control. */
function TestBar() {
  const hit = useWizard((s) => s.hit);

  useEffect(() => {
    if (!hit) return;
    const els = screenTargets(hit.ctl).flatMap((id) => [
      ...document.querySelectorAll(`[data-ctl="${id}"]`),
    ]);
    for (const el of els) el.classList.add("midi-hit");
    const t = setTimeout(() => {
      for (const el of els) el.classList.remove("midi-hit");
    }, 450);
    return () => {
      clearTimeout(t);
      for (const el of els) el.classList.remove("midi-hit");
    };
  }, [hit]);

  return (
    <div
      role="region"
      aria-label="Testmodus"
      className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-4 border-t-2 border-hot bg-chassis px-5 py-3 shadow-panel"
    >
      <FlaskConical className="size-6 shrink-0 text-hot" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold">Testmodus – bewege oder drücke etwas am Controller</p>
        <p
          className="truncate font-mono text-sm text-muted-foreground"
          data-testid="wizard-test-hit"
          aria-live="polite"
        >
          {hit
            ? `${ctlLabel(hit.ctl)}  ←  ${hit.text}`
            : "Noch nichts empfangen. Das zugehörige Element leuchtet gelb auf."}
        </p>
      </div>
      <button type="button" className={cn(btn, primary)} onClick={stopTest}>
        Testmodus beenden
      </button>
    </div>
  );
}

export function Wizard() {
  const open = useWizard((s) => s.open);
  const stage = useWizard((s) => s.stage);
  if (open && stage === "test") return <TestBar />;
  return <WizardDialog />;
}

function WizardDialog() {
  const open = useWizard((s) => s.open);
  const stage = useWizard((s) => s.stage);
  const tpl = useWizard((s) => s.tpl);
  const fit = useFitScreen(WIZ_BASE);

  return (
    <D.Root open={open} onOpenChange={(o) => !o && closeWizard()}>
      <D.Portal>
        <D.Content
          aria-describedby={undefined}
          style={fit}
          className="fixed left-0 top-0 z-50 flex flex-col bg-background text-foreground select-text focus:outline-hidden"
        >
          <header className="flex items-center gap-4 border-b border-border/60 bg-chassis px-6 py-3">
            <D.Title className="text-xl font-bold tracking-wide">Controller einrichten</D.Title>
            {stage !== "setup" && (
              <span className="text-base text-muted-foreground">{tpl.name}</span>
            )}
            <D.Close className={cn(btn, "ml-auto h-9")}>
              <X className="size-4" />{" "}
              {stage === "setup" ? "Schließen" : "Abbrechen (Zwischenstand bleibt)"}
            </D.Close>
          </header>
          <div className="flex-1 overflow-y-auto px-6">
            {stage === "setup" && <Setup />}
            {stage === "steps" && <Steps />}
            {stage === "led" && <LedTest />}
            {stage === "summary" && <Summary />}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
