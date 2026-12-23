/**
 * Auto-update rules for the desktop app (electron-updater, GitHub Releases).
 * Everything Electron-specific is passed in, so the rules run in plain Node (see
 * src/test/desktop-updater.test.ts):
 *   - check at start and every 4 hours, download in the background
 *   - when a download is ready, ask once; "Später" installs on quit
 *   - a failure (offline, no release yet) is logged and never thrown
 */
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

function createUpdater({ autoUpdater, dialog, getWindow, send, log, enabled }) {
  let status = { state: enabled ? "idle" : "disabled" };
  let asking = false;
  let timer = null;

  function set(next) {
    status = next;
    try {
      send(status);
    } catch {
      /* window is gone */
    }
  }

  function fail(error) {
    log.error(
      `Update-Suche fehlgeschlagen: ${error && error.message ? error.message : String(error)}`,
    );
    set({ state: "error" });
  }

  async function ask(version) {
    if (asking) return;
    asking = true;
    try {
      const options = {
        type: "info",
        title: "Update bereit",
        message: `Update auf Version ${version} ist bereit. Jetzt neu starten und installieren?`,
        detail: "Bei „Später“ wird das Update beim Beenden der App installiert.",
        buttons: ["Jetzt", "Später"],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      };
      const win = getWindow();
      const { response } = await (win
        ? dialog.showMessageBox(win, options)
        : dialog.showMessageBox(options));
      // Silent install, then start the new version again.
      if (response === 0) autoUpdater.quitAndInstall(true, true);
    } catch (error) {
      log.error(
        `Update-Dialog fehlgeschlagen: ${error && error.message ? error.message : String(error)}`,
      );
    } finally {
      asking = false;
    }
  }

  async function check() {
    if (!enabled) return status;
    if (status.state === "checking" || status.state === "downloading") return status;
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      fail(error);
    }
    return status;
  }

  function start() {
    if (!enabled || timer) return;
    autoUpdater.logger = log;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // "Später" → installed when the app quits
    autoUpdater.on("checking-for-update", () => set({ state: "checking" }));
    autoUpdater.on("update-available", (info) =>
      set({ state: "downloading", version: info.version, percent: 0 }),
    );
    autoUpdater.on("download-progress", (p) =>
      set({
        state: "downloading",
        ...(status.version ? { version: status.version } : {}),
        percent: Math.round(p.percent || 0),
      }),
    );
    autoUpdater.on("update-not-available", () => set({ state: "current" }));
    autoUpdater.on("update-downloaded", (info) => {
      set({ state: "ready", version: info.version });
      void ask(info.version);
    });
    autoUpdater.on("error", fail);
    void check();
    timer = setInterval(() => void check(), CHECK_EVERY_MS);
    if (timer.unref) timer.unref();
  }

  return { start, check, status: () => status };
}

module.exports = { createUpdater, CHECK_EVERY_MS };
