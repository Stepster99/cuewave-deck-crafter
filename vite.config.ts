// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    // SPA mode: the build also writes a static shell (dist/client/_shell.html). The whole app
    // renders in the browser, so the Electron shell serves dist/client and never runs dist/server.
    spa: { enabled: true },
  },
  // Pin the output layout. Outside Lovable, Nitro would otherwise write the client build to
  // .output/public (only the PWA plugin wrote to dist/client, leaving it without the app).
  // Lovable's own build uses this same layout, so dist/client is the client build everywhere.
  nitro: {
    output: {
      dir: "dist",
      serverDir: "{{ output.dir }}/server",
      publicDir: "{{ output.dir }}/client",
    },
  },
  vite: {
    // No `base: "./"` here: the shell uses absolute asset URLs, and the Electron shell serves
    // dist/client over http://127.0.0.1 (electron/main.cjs), so they resolve on every route.
    plugins: [
      // Offline support. The worker is registered only by src/pwa/register.ts.
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        filename: "sw.js",
        outDir: "dist/client",
        manifest: false, // public/manifest.webmanifest
        workbox: {
          navigateFallback: null,
          globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" && !url.pathname.startsWith("/~oauth"),
              handler: "NetworkFirst",
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: { cacheName: "webdj-assets" },
            },
          ],
        },
      }),
    ],
  },
});
