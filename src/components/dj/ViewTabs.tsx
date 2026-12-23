import { Library, WandSparkles } from "lucide-react";
import { useAuto } from "@/automix/store";
import { cn } from "@/lib/utils";
import { useStore } from "@/store";

/** Switches the lower half between the library and the mix view. */
export function ViewTabs({ className }: { className?: string }) {
  const view = useStore((s) => s.view);
  const running = useAuto((s) => s.running);
  const count = useAuto((s) => s.songs.length);
  const tab = (v: "library" | "mix", label: React.ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      onClick={() => useStore.setState({ view: v })}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold",
        view === v
          ? "border-primary bg-primary/20 text-primary"
          : "border-border bg-secondary shadow-key hover:border-primary",
      )}
    >
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Ansicht" className={cn("flex shrink-0 gap-1.5", className)}>
      {tab(
        "library",
        <>
          <Library className="size-3.5" /> Bibliothek
        </>,
      )}
      {tab(
        "mix",
        <>
          <WandSparkles className={cn("size-3.5", running && "animate-pulse")} /> Auto-Mix &amp;
          Beats
          {count > 0 && <span className="font-mono text-[10px]">{count}</span>}
        </>,
      )}
    </div>
  );
}
