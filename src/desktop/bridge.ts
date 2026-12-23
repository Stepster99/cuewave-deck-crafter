/**
 * The desktop shell's bridge (electron/preload.cjs). It exists only inside the Electron app;
 * in a browser `desktopApi()` is null and nothing desktop-related is shown.
 */
export type UpdateStatus = {
  state: "idle" | "disabled" | "checking" | "downloading" | "current" | "ready" | "error";
  version?: string;
  percent?: number;
};

export interface DesktopApi {
  getVersion(): Promise<string>;
  getStatus(): Promise<UpdateStatus>;
  checkForUpdates(): Promise<UpdateStatus>;
  onStatus(callback: (status: UpdateStatus) => void): () => void;
  /** Mix recording straight to disk (Musik/WebDJ Aufnahmen). Missing in older app versions. */
  recOpen?(
    format: "wav" | "mp3",
    name: string,
    header: Uint8Array | null,
  ): Promise<{ id: number; file: string } | null>;
  recWrite?(id: number, data: Uint8Array): Promise<boolean>;
  recClose?(id: number): Promise<string | null>;
  recReveal?(file: string): Promise<boolean>;
  /** Where a dropped/picked file lives on the PC (null if unknown). */
  trackPath?(file: File): string | null;
  /** Local address that streams a track from disk (null if it is gone; missing in older versions). */
  trackUrl?(path: string): Promise<string | null>;
  /** Read a library track from its place on the PC (null if it is gone). */
  trackRead?(path: string): Promise<Uint8Array | null>;
}

export function desktopApi(): DesktopApi | null {
  if (typeof window === "undefined") return null;
  return (window as { webdjDesktop?: DesktopApi }).webdjDesktop ?? null;
}

export function updateText(status: UpdateStatus): string {
  switch (status.state) {
    case "checking":
      return "Suche nach Updates…";
    case "downloading":
      return `Update${status.version ? ` ${status.version}` : ""} wird geladen… ${status.percent ?? 0} %`;
    case "current":
      return "Aktuell";
    case "ready":
      return `Update${status.version ? ` ${status.version}` : ""} bereit – wird beim Beenden installiert`;
    case "error":
      return "Update-Suche nicht möglich (offline oder noch keine Veröffentlichung)";
    case "disabled":
      return "Updates nur in der installierten App";
    default:
      return "";
  }
}
