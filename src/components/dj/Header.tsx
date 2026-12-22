import { Circle, Download, Trash2, Upload, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { revealLastRecording, setRecFormat, toggleRecording } from "@/audio/recorder";
import { recTime } from "@/audio/wav";
import { desktopApi } from "@/desktop/bridge";
import { setQuantize } from "@/controls/actions";
import { HIDDEN_CTLS, HIDDEN_LABELS } from "@/controls/defs";
import { cn } from "@/lib/utils";
import {
  applyPreset, clearMap, exportMap, importMap, selectLearn, setMidiInput, toggleLearn,
} from "@/midi/midi";
import { PRESETS } from "@/midi/presets";
import { openWizard } from "@/midi/wizardRun";
import { useStore } from "@/store";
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
  const recStart = useStore((s) => s.recStart);
  const lastRecording = useStore((s) => s.lastRecording);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!recStart) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [recStart]);
  const logLine = useStore((s) => s.log);
  const file = useRef<HTMLInputElement>(null);
  const hidden = (HIDDEN_CTLS as readonly string[]).includes(learnTarget ?? "") ? (learnTarget ?? "") : "";

  return (
    <>
      <header className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-chassis px-3.5 py-2">
        <h1 className="mr-auto flex items-center gap-2 text-base font-bold tracking-[0.25em]">
          <span className="flex gap-0.5">
            <span className="size-2.5 rounded-full bg-deck-a" />
            <span className="size-2.5 rounded-full bg-deck-b" />
          </span>
          WEBDJ PRO
        </h1>

        <Pick
          label="MIDI-Eingang"
          value={midiIn}
          onChange={setMidiInput}
          options={[{ value: "*", label: "Alle MIDI-Eingänge" }, ...inputs.map((i) => ({ value: i.id, label: i.label }))]}
          className="w-44"
        />
        <Pick
          label="Mapping-Vorlage"
          value=""
          onChange={(v) => void applyPreset(v)}
          options={PRESETS.filter((p) => Object.keys(p.map).length).map((p) => ({ value: p.id, label: p.name }))}
          placeholder="Vorlage laden…"
          className="w-36"
        />
        <button type="button" onClick={openWizard} className={btn} title="Geführte Belegung Schritt für Schritt">
          <Wand2 className="size-3.5" /> Controller einrichten
        </button>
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
            className="w-48 border-deck-b"
          />
        )}
        <button type="button" onClick={exportMap} className={btn} title="Mapping als JSON exportieren">
          <Download className="size-3.5" /> Export
        </button>
        <button type="button" onClick={() => file.current?.click()} className={btn} title="Mapping aus JSON importieren">
          <Upload className="size-3.5" /> Import
        </button>
        <button type="button" onClick={() => void clearMap()} className={btn} title="Alle Zuweisungen löschen">
          <Trash2 className="size-3.5" /> Mapping löschen
        </button>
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
          className={cn(btn, recording && "border-rec bg-rec text-foreground")}
        >
          <Circle className={cn("size-3 fill-rec text-rec", recording && "animate-pulse fill-foreground text-foreground")} />
          {recording && recStart ? recTime(Date.now() - recStart) : "REC"}
        </button>
        {!recording && lastRecording && desktopApi()?.recReveal && (
          <button type="button" onClick={revealLastRecording} className={btn} title={lastRecording}>
            Aufnahme zeigen
          </button>
        )}
      </header>
      <div
        role="status"
        className="flex items-center justify-between gap-4 bg-chassis/60 px-3.5 py-1 font-mono text-[11px] text-muted-foreground"
      >
        <span className="mr-auto truncate">{logLine}</span>
        <DesktopUpdate />
        <span className="shrink-0">{mapCount} MIDI-Zuweisungen</span>
      </div>
    </>
  );
}
