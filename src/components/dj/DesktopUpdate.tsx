import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { desktopApi, updateText, type UpdateStatus } from "@/desktop/bridge";
import { cn } from "@/lib/utils";

/** Version and "Nach Updates suchen" — rendered only inside the desktop app. */
export function DesktopUpdate() {
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState<UpdateStatus>({ state: "idle" });

  useEffect(() => {
    const api = desktopApi();
    if (!api) return;
    let alive = true;
    void api.getVersion().then((v) => alive && setVersion(v));
    void api.getStatus().then((s) => alive && setStatus(s));
    const off = api.onStatus(setStatus);
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (!version) return null;
  const busy = status.state === "checking" || status.state === "downloading";
  const text = updateText(status);

  return (
    <span className="flex shrink-0 items-center gap-2">
      {text && <span>{text}</span>}
      <span>Version {version}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void desktopApi()?.checkForUpdates().then(setStatus)}
        className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-foreground transition-colors hover:border-primary disabled:opacity-50"
      >
        <RefreshCw className={cn("size-3", busy && "animate-spin")} /> Nach Updates suchen
      </button>
    </span>
  );
}
