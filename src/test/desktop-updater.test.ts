import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Status = { state: string; version?: string; percent?: number };
type Updater = { start(): void; check(): Promise<Status>; status(): Status };
const { createUpdater, CHECK_EVERY_MS } = createRequire(import.meta.url)(
  "../../electron/updater.cjs",
) as {
  createUpdater(deps: Record<string, unknown>): Updater;
  CHECK_EVERY_MS: number;
};

function setup(answer = 1, enabled = true) {
  const autoUpdater = Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    logger: null as unknown,
    checkForUpdates: vi.fn(async () => null),
    quitAndInstall: vi.fn(),
  });
  const dialog = {
    showMessageBox: vi.fn(async (_options: { message: string; buttons: string[] }) => ({
      response: answer,
    })),
  };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const sent: Status[] = [];
  const updater = createUpdater({
    autoUpdater,
    dialog,
    log,
    enabled,
    getWindow: () => null,
    send: (s: Status) => sent.push(s),
  });
  return { autoUpdater, dialog, log, sent, updater };
}

describe("Desktop-Updates", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("sucht beim Start und danach alle 4 Stunden, lädt im Hintergrund", async () => {
    const { autoUpdater, updater } = setup();
    updater.start();
    expect(CHECK_EVERY_MS).toBe(4 * 60 * 60 * 1000);
    expect(autoUpdater.autoDownload).toBe(true);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000 - 1);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it("fragt nach dem Laden auf Deutsch; „Jetzt“ startet neu und installiert", async () => {
    const { autoUpdater, dialog, updater } = setup(0);
    updater.start();
    autoUpdater.emit("update-downloaded", { version: "1.2.0" });
    await vi.advanceTimersByTimeAsync(0);
    const options = dialog.showMessageBox.mock.calls[0]?.[0];
    expect(options?.message).toBe(
      "Update auf Version 1.2.0 ist bereit. Jetzt neu starten und installieren?",
    );
    expect(options?.buttons).toEqual(["Jetzt", "Später"]);
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it("„Später“ installiert erst beim Beenden", async () => {
    const { autoUpdater, updater } = setup(1);
    updater.start();
    autoUpdater.emit("update-downloaded", { version: "1.2.0" });
    await vi.advanceTimersByTimeAsync(0);
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(autoUpdater.autoInstallOnAppQuit).toBe(true);
    expect(updater.status()).toEqual({ state: "ready", version: "1.2.0" });
  });

  it("Fehler (offline, kein Release) werden nur protokolliert", async () => {
    const { autoUpdater, log, updater } = setup();
    autoUpdater.checkForUpdates.mockRejectedValue(new Error("net::ERR_INTERNET_DISCONNECTED"));
    updater.start();
    await expect(updater.check()).resolves.toEqual({ state: "error" });
    expect(() => autoUpdater.emit("error", new Error("404"))).not.toThrow();
    expect(log.error).toHaveBeenCalled();
  });

  it("sucht nicht, wenn die App nicht installiert ist (Entwicklung)", async () => {
    const { autoUpdater, updater } = setup(1, false);
    updater.start();
    await expect(updater.check()).resolves.toEqual({ state: "disabled" });
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  });
});
