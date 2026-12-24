import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { initApp } from "@/app/init";
import { hasMidi, hasSinkId } from "@/audio/engine";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";
import { useTrainer } from "@/trainer/run";
import { DeckPanel } from "./DeckPanel";
import { useFitScreen } from "./fit";
import { Header } from "./Header";
import { LibraryPanel } from "./LibraryPanel";
import { Mixer } from "./Mixer";
import { TrainerHints, TrainerPanel } from "./TrainerPanel";
import { Wizard } from "./Wizard";

function BrowserBanner() {
  if (hasMidi && hasSinkId) return null;
  const missing = [
    !hasMidi && "MIDI-Controller",
    !hasSinkId && "die Auswahl der Audio-Ausgänge",
  ].filter(Boolean);
  return (
    <div
      role="alert"
      className="flex items-center gap-2 bg-cue px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
    >
      <TriangleAlert className="size-4 shrink-0" />
      Dieser Browser unterstützt {missing.join(" und ")} nicht. Bitte Chrome oder Edge verwenden.
    </div>
  );
}

function ConfirmDialog() {
  const c = useStore((s) => s.confirm);
  return (
    <AlertDialog open={!!c} onOpenChange={(open) => !open && c?.resolve(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Bitte bestätigen</AlertDialogTitle>
          <AlertDialogDescription>{c?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => c?.resolve(false)}>Abbrechen</AlertDialogCancel>
          <AlertDialogAction onClick={() => c?.resolve(true)}>{c?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function DjApp() {
  const learn = useStore((s) => s.learn);
  const fit = useFitScreen();
  const trainer = useTrainer((s) => s.open);
  const live = useTrainer((s) => s.stage === "live");
  useEffect(initApp, []);

  return (
    <div
      style={fit}
      className={cn(
        "flex flex-col overflow-hidden bg-background text-foreground",
        learn && "learn-mode",
      )}
    >
      <BrowserBanner />
      <Header />
      <main className="flex min-h-0 flex-1 flex-col gap-2 p-2">
        <div className="grid h-[54%] min-h-[370px] shrink-0 grid-cols-[minmax(0,1fr)_300px_minmax(0,1fr)] gap-2">
          <DeckPanel id="A" />
          <Mixer />
          <DeckPanel id="B" />
        </div>
        <div className="flex min-h-0 flex-1 gap-2">
          {(!trainer || live) && <LibraryPanel />}
          {trainer && <TrainerPanel />}
        </div>
      </main>
      <ConfirmDialog />
      {trainer && live && <TrainerHints />}
      <Wizard />
    </div>
  );
}
