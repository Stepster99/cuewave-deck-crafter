import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// The DJ app talks to Web Audio, Web MIDI and IndexedDB, so it only ever loads in the browser.
const DjApp = lazy(() => import("@/components/dj/DjApp"));

const TITLE = "WebDJ Pro – 2-Deck-DJ-Software im Browser";
const DESCRIPTION =
  "Professionell auflegen im Browser: zwei Decks, Mixer mit EQ, Filter und Echo, Kopfhörer-Vorhören, MIDI-Controller mit Learn und LED-Feedback, Track-Bibliothek und Aufnahme – alles lokal.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm font-bold tracking-[0.25em] text-muted-foreground">
      WEBDJ PRO
    </div>
  );
}

function Index() {
  // Until the page is live, render only an empty boundary: that is exactly what the server page
  // and the static shell (dist/client/_shell.html, used by the desktop app) contain here.
  const hydrated = useHydrated();
  return (
    <Suspense fallback={hydrated ? <Loading /> : null}>{hydrated ? <DjApp /> : null}</Suspense>
  );
}
