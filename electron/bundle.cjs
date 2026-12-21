/**
 * Runs after `vite build` (see "electron:build" in package.json and the release workflow).
 * Bundles the main process with electron-updater into one file, dist/electron/main.cjs, and
 * copies the preload script next to it. The installer therefore ships no node_modules.
 */
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const OUT = path.join(__dirname, "..", "dist", "electron");

fs.mkdirSync(OUT, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(__dirname, "main.cjs")],
  outfile: path.join(OUT, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["electron"],
  logLevel: "warning",
});
fs.copyFileSync(path.join(__dirname, "preload.cjs"), path.join(OUT, "preload.cjs"));
console.log(`[electron:build] Hauptprozess gebündelt: ${path.join(OUT, "main.cjs")}`);
