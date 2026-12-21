> **Arbeitsweise (ab Version 1.0.3):** Kein Lovable mehr. Entwickelt wird nur noch auf dem Zweig `desktop`
> (Code, Oberfläche, Releases über GitHub Actions „Release“ mit Branch `desktop`). `main` bleibt eingefroren.

<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## WebDJ Pro architecture

- **Local only.** No backend, no sign-in: tracks live in IndexedDB (`src/library`), MIDI mappings in localStorage. Why: the app must run offline and as a desktop app.
- **Audio engine outside React.** `src/audio`, `src/midi`, `src/controls` and `src/app` hold no React; the UI reads Zustand (`src/store.ts`) and per-frame values through `useFrame` (requestAnimationFrame), never through React state. Why: audio timing must not depend on renders.
- **Browser-only modules.** Everything that touches Web Audio/MIDI/IndexedDB is reached only through the lazy `DjApp` in `src/routes/index.tsx`, rendered only after `useHydrated()` inside an otherwise empty `<Suspense>` (this matches the static shell; other shapes cause a hydration error there); never import `src/audio/engine.ts` (or anything importing it) from a route statically. Why: pages are server-rendered first.
- **One action table.** Screen controls, MIDI and keyboard all go through `src/controls/actions.ts`; control ids and value curves are in `src/controls/defs.ts`. Pure math lives in `src/audio/math.ts` and `src/midi/mapping.ts` and is covered by `src/test/dj-rules.test.ts`.
- **MIDI presets** are JSON files in `src/midi/presets/`, picked up automatically. One shape for presets, exports and the stored mapping: `{ name, controller, steps, map, shift, ledFeedback }` (`Profile` in `src/midi/mapping.ts`); SHIFT-layer keys carry the prefix `shift+`; a 14-bit CC pair is one entry under its MSB key (mode `abs14`). SysEx is requested when available and never required. The setup assistant's rules are pure (`src/midi/wizard.ts`, tested in `src/test/midi-wizard.test.ts`); timers and storage sit in `src/midi/wizardRun.ts`. Controller-only modes (pad mode, vinyl, kills) live in `src/controls/modes.ts`, not in `Deck`.
- **Offline.** `vite-plugin-pwa` generates `/sw.js`; only `src/pwa/register.ts` registers it (never in dev or previews).
- **Electron.** The build runs in SPA mode (`tanstackStart.spa` in `vite.config.ts`) and writes `dist/client/_shell.html`; `nitro.output` in `vite.config.ts` pins that layout (without it a build outside Lovable goes to `.output/public`), and `electron/check-build.cjs` stops `electron:build` when the shell is missing. `electron/main.cjs` serves only static files from `dist/client` over `http://127.0.0.1` (`electron/static-server.cjs`, plain Node, unknown paths → shell); it never runs `dist/server`. Do not use `loadFile` or `base: "./"`. Why: the server build targets Cloudflare, and a `file://` origin breaks absolute asset URLs, the worker and saved data. Keep every route client-renderable.
- **Desktop releases.** `package.json` `version` is the source; `.github/workflows/release.yml` builds on a `v*` tag or manual run and publishes to GitHub Releases, which `electron-updater` reads. The installer ships no `node_modules`: `electron/bundle.cjs` bundles `electron/main.cjs` with electron-updater into `dist/electron/main.cjs` (`extraMetadata.main`). Update rules live in `electron/updater.cjs` with everything Electron-specific injected (tested in `src/test/desktop-updater.test.ts`); the page talks to the shell only through `electron/preload.cjs` → `src/desktop/bridge.ts`. Electron, electron-builder, electron-updater and esbuild are pinned to exact versions. Why: users never build locally, and CI builds must be reproducible.
