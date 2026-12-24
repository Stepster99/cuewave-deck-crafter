import {
  ChevronDown,
  Circle,
  Download,
  FolderOpen,
  Gamepad2,
  GraduationCap,
  RotateCcw,
  Speaker,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { revealLastRecording, setRecFormat, toggleRecording } from "@/audio/recorder";
import { recTime } from "@/audio/wav";
import { desktopApi } from "@/desktop/bridge";
import { chooseHeadphoneOutput, chooseMasterOutput, unlockDevices } from "@/audio/outputs";
import {
  audioStats,
  bufferSize,
  MAX_SPEAKER_DELAY,
  savedSpeakerDelay,
  setBufferSize,
  setSpeakerDelay,
  startClickTest,
  type BufferSize,
} from "@/audio/engine";
import { restartSound } from "@/audio/watchdog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { setLevel, setQuantize } from "@/controls/actions";
import { HIDDEN_CTLS, HIDDEN_LABELS } from "@/controls/defs";
import { cn } from "@/lib/utils";
import {
  applyPreset,
  clearMap,
  exportMap,
  importMap,
  selectLearn,
  setMidiInput,
  toggleLearn,
} from "@/midi/midi";
import { PRESETS } from "@/midi/presets";
import { openWizard } from "@/midi/wizardRun";
import { useStore } from "@/store";
import { openTrainer, useTrainer } from "@/trainer/run";
import { DesktopUpdate } from "./DesktopUpdate";
import { Pick } from "./Pick";

const btn =
  "flex h-8 items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 text-xs font-semibold shadow-key transition-colors hover:border-primary";

export function Header() {
  const learn = useStore((s) => s.learn);
  const learnTarget = useStore((s) => s.learnTarget);
  const midiIn = useStore((s) => s.midiIn);
  const inputs = useStore((s) => s.midiInputs);
  const mapCount = useStore((s) => s.mapCount);
  const recording = useStore((s) => s.recording);
  const recFormat = useStore((s) => s.recFormat);
  const quantize = useStore((s) => s.quantize);
  const level = useStore((s) => s.level);
  const trainer = useTrainer((s) => s.open);
  const recStart = useStore((s) => s.recStart);
  const lastRecording = useStore((s) => s.lastRecording);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!recStart) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [recStart]);
  const logLine = useStore((s) => s.log);
  const outputs = useStore((s) => s.outputs);
  const outMaster = useStore((s) => s.outMaster);
  const outHp = useStore((s) => s.outHp);
  const devs = outputs.map((o) => ({ value: o.id, label: o.label }));
  const file = useRef<HTMLInputElement>(null);
  const hidden = (HIDDEN_CTLS as readonly string[]).includes(learnTarget ?? "")
    ? (learnTarget ?? "")
    : "";

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/60 bg-chassis px-3">
      <h1 className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-[0.25em]">
        <span className="flex gap-0.5">
          <span className="size-2.5 rounded-full bg-deck-a" />
          <span className="size-2.5 rounded-full bg-deck-b" />
        </span>
        WEBDJ PRO
      </h1>

      <Popover>
        <PopoverTrigger className={btn}>
          <Gamepad2 className="size-3.5" /> Controller{" "}
          <span className="font-mono text-muted-foreground">{mapCount}</span>
          <ChevronDown className="size-3" />
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-64 flex-col gap-2 p-3">
          <Label text="MIDI-Eingang">
            <Pick
              label="MIDI-Eingang"
              value={midiIn}
              onChange={setMidiInput}
              options={[
                { value: "*", label: "Alle MIDI-Eingänge" },
                ...inputs.map((i) => ({ value: i.id, label: i.label })),
              ]}
            />
          </Label>
          <Label text="Vorlage">
            <Pick
              label="Vorlage laden"
              value=""
              onChange={(v) => void applyPreset(v)}
              options={PRESETS.filter((p) => Object.keys(p.map).length).map((p) => ({
                value: p.id,
                label: p.name,
              }))}
              placeholder="Vorlage laden…"
            />
          </Label>
          <button type="button" onClick={openWizard} className={btn}>
            <Wand2 className="size-3.5" /> Controller einrichten
          </button>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={exportMap}
              className={cn(btn, "justify-center px-1")}
              title="Mapping als JSON exportieren"
            >
              <Download className="size-3.5" /> Export
            </button>
            <button
              type="button"
              onClick={() => file.current?.click()}
              className={cn(btn, "justify-center px-1")}
              title="Mapping aus JSON importieren"
            >
              <Upload className="size-3.5" /> Import
            </button>
            <button
              type="button"
              onClick={() => void clearMap()}
              className={cn(btn, "justify-center px-1")}
              title="Alle Zuweisungen löschen"
            >
              <Trash2 className="size-3.5" /> Löschen
            </button>
          </div>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Mapping-Datei importieren"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importMap(f);
              e.target.value = "";
            }}
          />
        </PopoverContent>
      </Popover>

      <button
        type="button"
        aria-pressed={learn}
        onClick={toggleLearn}
        className={cn(btn, learn && "border-deck-b bg-deck-b text-primary-foreground")}
      >
        MIDI LEARN
      </button>
      {learn && (
        <Pick
          label="Ziel ohne Bildschirm-Element"
          value={hidden}
          onChange={selectLearn}
          options={HIDDEN_CTLS.map((c) => ({ value: c, label: HIDDEN_LABELS[c] ?? c }))}
          placeholder="Weitere Ziele…"
          className="w-44 border-deck-b"
        />
      )}

      <Popover>
        <PopoverTrigger className={btn}>
          <Speaker className="size-3.5" /> Audio <ChevronDown className="size-3" />
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-64 flex-col gap-2 p-3">
          <button type="button" onClick={() => void unlockDevices()} className={btn}>
            Audio-Geräte freigeben
          </button>
          <Label text="Master-Ausgang">
            <Pick
              label="Master-Ausgang"
              value={outMaster}
              onChange={(v) => void chooseMasterOutput(v)}
              options={devs}
              placeholder="Standard"
            />
          </Label>
          <Label text="Kopfhörer-Ausgang">
            <Pick
              label="Kopfhörer-Ausgang"
              value={outHp}
              onChange={(v) => void chooseHeadphoneOutput(v)}
              options={[{ value: "off", label: "– aus –" }, ...devs]}
            />
          </Label>
          <Label text="Audio-Puffer (bei Aussetzern größer stellen)">
            <Pick
              label="Audio-Puffer"
              value={bufferSize}
              onChange={(v) => setBufferSize(v as BufferSize)}
              options={[
                { value: "interactive", label: "Klein – schnellste Reaktion" },
                { value: "balanced", label: "Mittel – empfohlen" },
                { value: "playback", label: "Groß – am stabilsten" },
              ]}
            />
          </Label>
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={level}
              onChange={(e) => setLevel(e.target.checked)}
              className="accent-primary"
            />
            Alle Lieder gleich laut
          </label>
          <SpeakerDelay />
          <button
            type="button"
            onClick={() => void restartSound()}
            className={cn(btn, "justify-center")}
            title="Hilft, wenn plötzlich kein Ton mehr kommt – ohne die App neu zu starten"
          >
            <RotateCcw className="size-3.5" /> Ton neu starten
          </button>
          <AudioStats />
        </PopoverContent>
      </Popover>

      <span
        role="status"
        className="mx-2 min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground"
        title={logLine}
      >
        {logLine}
      </span>
      <DesktopUpdate />

      <button
        type="button"
        aria-pressed={trainer}
        onClick={() => openTrainer(!trainer)}
        className={cn(btn, trainer && "border-primary bg-primary/20 text-primary")}
        title="Trainer: Schritt für Schritt auflegen lernen"
      >
        <GraduationCap className="size-3.5" /> Trainer
      </button>
      <button
        type="button"
        aria-pressed={quantize}
        onClick={() => setQuantize(!quantize)}
        className={cn(btn, quantize && "border-primary bg-primary/20 text-primary")}
        title="Quantize: Cue, Hot Cues und Loops rasten auf den nächsten Schlag ein"
      >
        Q
      </button>
      <select
        aria-label="Aufnahmeformat"
        title="Aufnahmeformat"
        value={recFormat}
        disabled={recording}
        onChange={(e) => setRecFormat(e.target.value === "mp3" ? "mp3" : "wav")}
        className={cn(btn, "pr-1")}
      >
        <option value="wav">WAV</option>
        <option value="mp3">MP3</option>
      </select>
      <button
        type="button"
        aria-pressed={recording}
        onClick={toggleRecording}
        className={cn(
          btn,
          "min-w-[76px] justify-center",
          recording && "border-rec bg-rec text-foreground",
        )}
      >
        <Circle
          className={cn(
            "size-3 fill-rec text-rec",
            recording && "animate-pulse fill-foreground text-foreground",
          )}
        />
        {recording && recStart ? recTime(Date.now() - recStart) : "REC"}
      </button>
      {!recording && lastRecording && desktopApi()?.recReveal && (
        <button
          type="button"
          onClick={revealLastRecording}
          className={btn}
          title={`Aufnahme zeigen: ${lastRecording}`}
        >
          <FolderOpen className="size-3.5" />
        </button>
      )}
    </header>
  );
}

/** Lines up wireless headphones with the speakers. */
function SpeakerDelay() {
  const [ms, setMs] = useState(savedSpeakerDelay);
  const [testing, setTesting] = useState(false);
  useEffect(() => (testing ? startClickTest() : undefined), [testing]);
  return (
    <Label text={`Funk-Kopfhörer ausgleichen: ${ms} ms`}>
      <input
        type="range"
        min={0}
        max={MAX_SPEAKER_DELAY}
        step={5}
        value={ms}
        aria-label="Lautsprecher verzögern (ms)"
        onChange={(e) => {
          setMs(Number(e.target.value));
          setSpeakerDelay(Number(e.target.value));
        }}
        className="accent-primary"
      />
      <button
        type="button"
        aria-pressed={testing}
        onClick={() => setTesting(!testing)}
        title="Klick auf Lautsprechern und Kopfhörer: Regler schieben, bis beide genau zusammenfallen"
        className={cn(
          btn,
          "justify-center normal-case tracking-normal text-foreground",
          testing && "border-primary bg-primary/20 text-primary",
        )}
      >
        {testing ? "Test-Klick stoppen" : "Test-Klick auf beiden abspielen"}
      </button>
    </Label>
  );
}

/** Live latency and dropout counter, to find out why playback stutters. */
function AudioStats() {
  const [st, setSt] = useState(audioStats);
  const issue = useStore((s) => s.soundIssue);
  useEffect(() => {
    const t = setInterval(() => setSt(audioStats()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="font-mono text-[10px] leading-relaxed text-muted-foreground">
      Verzögerung {st.latency} ms · {st.rate / 1000} kHz
      {st.drops !== null && (
        <>
          {" · "}
          <span className={st.drops ? "text-rec" : "text-vu-green"}>Aussetzer: {st.drops}</span>
        </>
      )}
      {issue && <span className="block text-hot">Letzte Störung {issue}</span>}
    </p>
  );
}

function Label({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
      {text}
      {children}
    </label>
  );
}
