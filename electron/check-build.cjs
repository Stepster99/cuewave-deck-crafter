/**
 * Runs between `vite build` and electron-builder (see "electron:build" in package.json).
 * Stops the packaging when the client build is missing, so no empty installer is produced.
 */
const fs = require("node:fs");
const path = require("node:path");

const CLIENT = path.join(__dirname, "..", "dist", "client");
const shell = path.join(CLIENT, "_shell.html");
const assets = path.join(CLIENT, "assets");
const problems = [];

if (!fs.existsSync(shell)) problems.push(`Shell fehlt: ${shell}`);
const scripts = fs.existsSync(assets)
  ? fs.readdirSync(assets).filter((f) => f.endsWith(".js"))
  : [];
if (scripts.length === 0) problems.push(`Keine Skripte in: ${assets}`);

if (problems.length) {
  console.error("\n[electron:build] Abbruch – der Client-Build ist unvollständig:");
  for (const p of problems) console.error(`  - ${p}`);
  const found = fs.existsSync(CLIENT)
    ? fs.readdirSync(CLIENT).join(", ") || "(leer)"
    : "(Ordner fehlt)";
  console.error(`  Inhalt von ${CLIENT}: ${found}`);
  console.error(
    "  Erwartet wird die Ausgabe von „vite build“ in dist/client (nitro.output in vite.config.ts).\n",
  );
  process.exit(1);
}
console.log(`[electron:build] Client-Build ok: ${shell} und ${scripts.length} Skripte in assets/`);
