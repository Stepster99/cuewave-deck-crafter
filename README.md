# Welcome to your Lovable project

> **Arbeitszweig:** Die Desktop-App wird auf dem Zweig `desktop` weiterentwickelt und von dort veröffentlicht
> (Actions → Release → „Run workflow“ mit Branch `desktop`). `main` ist mit Lovable verbunden und bleibt
> vorerst auf dem Stand von Version 1.0.3.


This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

`npm run dev` startet die App auf <http://localhost:8080> (ist der Port belegt, nimmt Vite den nächsten freien und zeigt ihn im Terminal an).

## Desktop-App (Electron)

Die App wird im SPA-Modus gebaut: `npm run build` schreibt nach `dist/client` eine statische Shell (`_shell.html`) samt Assets. Die Desktop-App liefert nur diese Dateien über eine lokale Adresse (`http://127.0.0.1:<fester Port>`) aus – es läuft kein Server-Build. Unbekannte Pfade bekommen die Shell.

```sh
npm install              # Abhängigkeiten
npm run build            # Web-Build nach dist/client

# Entwicklung: zwei Terminals
npm run dev              # Terminal 1 – App auf http://localhost:8080
npm run electron:dev     # Terminal 2 – Electron-Fenster lädt diese Adresse

# Installationspaket für das aktuelle Betriebssystem
npm run electron:build   # baut die App und packt sie; Ausgabe in release/
```

- Läuft der Dev-Server auf einem anderen Port: `ELECTRON_DEV_URL=http://localhost:8081 npm run electron:dev` (Windows PowerShell: `$env:ELECTRON_DEV_URL="http://localhost:8081"; npm run electron:dev`).
- Electron, electron-builder und electron-updater sind feste Abhängigkeiten in `package.json` (genaue Versionen); `npm install` lädt sie mit.
- `electron:build` bündelt den Hauptprozess samt electron-updater in eine Datei (`electron/bundle.cjs` → `dist/electron/main.cjs`); der Installer enthält deshalb kein `node_modules`. Ein lokaler Build veröffentlicht nichts.
- `electron:build` bricht vor dem Packen ab, wenn `dist/client/_shell.html` oder die Assets fehlen (`electron/check-build.cjs`) – so entsteht kein leerer Installer. Der Ausgabeordner `dist/client` ist in `vite.config.ts` (`nitro.output`) festgelegt.
- Ziele: Windows (NSIS-Installer), macOS (DMG), Linux (AppImage) – jeweils auf dem passenden Betriebssystem bauen. Die Pakete sind unsigniert.
- MIDI (inkl. SysEx), Audio-Geräte und die Ausgangswahl sind in `electron/main.cjs` ohne Rückfrage freigegeben.
- Bibliothek und MIDI-Zuweisungen hängen an der lokalen Adresse; der Port leitet sich aus dem Produktnamen „WebDJ Pro“ ab – den Namen daher nicht ändern.

### Erstinstallation (Windows)

1. Auf GitHub im Repository rechts auf **Releases** klicken und das neueste Release öffnen.
2. Unter **Assets** die Datei `WebDJ-Pro-Setup-X.Y.Z.exe` herunterladen und starten.
3. Der Installer ist unsigniert: Windows zeigt „Der Computer wurde durch Windows geschützt“ → **Weitere Informationen** → **Trotzdem ausführen**.

Danach muss nichts mehr von Hand installiert werden – die App aktualisiert sich selbst.

### Automatische Updates

- Die installierte App sucht beim Start und danach alle 4 Stunden im neuesten GitHub Release nach einer neueren Version und lädt sie im Hintergrund.
- Ist das Update geladen, fragt die App: „Update auf Version X ist bereit. Jetzt neu starten und installieren?“ – **Jetzt** startet neu, bei **Später** wird beim Beenden installiert.
- In der Statuszeile unter der Kopfzeile stehen die Versionsnummer und der Button **Nach Updates suchen** (nur in der Desktop-App).
- Ohne Internet oder ohne Release passiert nichts; die App läuft normal weiter. Protokoll: `%APPDATA%\WebDJ Pro\update.log`.
- Das Repository muss **öffentlich** sein, sonst kann die App die Releases nicht lesen.
- Die Signaturprüfung für Updates ist abgeschaltet (`win.verifyUpdateCodeSignature: false` in `electron-builder.json`), weil die Installer unsigniert sind. Geprüft wird weiterhin die Prüfsumme aus `latest.yml`.
- macOS: Updates funktionieren dort nur mit signierter App; Linux nur als AppImage.

**Bibliothek und MIDI-Zuweisungen bleiben nach einem Update erhalten.** Sie liegen nicht im Programmordner, sondern im Benutzerprofil (`%APPDATA%\WebDJ Pro`) und gehören zur lokalen Adresse `http://127.0.0.1:20551`. Der Port (20551) wird aus dem Produktnamen „WebDJ Pro“ berechnet und ist damit in jeder Version gleich; das Update ersetzt nur den Programmordner. Verloren gehen die Daten nur, wenn `productName` geändert oder der Ordner im Benutzerprofil gelöscht wird.

### Neue Version veröffentlichen (ohne lokales Bauen)

Die Versionsnummer steht in `package.json` (`"version"`). Den Rest erledigt GitHub (`.github/workflows/release.yml`).

1. In `package.json` die Version erhöhen, z. B. von `1.0.0` auf `1.0.1` (direkt auf GitHub: Datei öffnen → Stift-Symbol → ändern → **Commit changes**).
2. Den Build starten – eine der beiden Möglichkeiten:
   - **Actions** → links **Release** → **Run workflow** → **Run workflow**. Tag und Release `v1.0.1` werden automatisch angelegt (der Tag muss vorher nicht existieren).
   - oder **Releases** → **Draft a new release** → **Choose a tag** → `v1.0.1` eintippen → **Create new tag** → **Publish release**. Der Tag muss genau `v` + Version aus `package.json` sein, sonst bricht der Build mit einem Hinweis ab.
3. Nach etwa 5–10 Minuten liegen im Release der Installer (`WebDJ-Pro-Setup-1.0.1.exe`), die `.blockmap` und `latest.yml`. Installierte Apps finden die Version von selbst.

Hinweise:

- Einmalig prüfen: **Settings → Actions → General** → Actions sind erlaubt. Ein eigenes Token ist nicht nötig, der Workflow nutzt das automatische `GITHUB_TOKEN`.
- Eine Version kann nur einmal veröffentlicht werden; für jede Veröffentlichung die Nummer erhöhen.
- Beim manuellen Start lässt sich „Zusätzlich macOS und Linux bauen“ ankreuzen (optional, ungetestet).
- `repository` in `package.json` enthält einen Platzhalter (`DEIN-GITHUB-NAME`). Für den Workflow spielt er keine Rolle (dort wird das echte Repository eingesetzt); nur wer lokal mit `npm run electron:build` baut und Updates will, trägt dort sein Repository ein.
- Der Ordner `release/` (lokale Build-Ausgabe) gehört in `.gitignore`: dort die Zeile `release` ergänzen.

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Controller einrichten (Assistent)

Der Button „Controller einrichten“ führt Schritt für Schritt durch jedes Bedienelement und erzeugt daraus eine Belegung.

- Vorlagen mit Schrittliste liegen in `src/midi/presets/` (z. B. `numark-mixtrack-go.json`), dazu gibt es „Eigener Controller – alle Funktionen“.
- „Als Datei exportieren“ schreibt `<vorlage>.json` mit den Feldern `name`, `controller`, `steps`, `map`, `shift`, `ledFeedback`. Diese Datei kann die Vorlage in `src/midi/presets/` 1:1 ersetzen; sie erscheint dann auch im Menü „Vorlage laden…“.
- SHIFT-Ebene: Tasten in `shift` gelten als SHIFT, solange sie gehalten werden. Dann wird zuerst der Schlüssel `shift+note:…` gesucht, sonst gilt die normale Belegung. Kurzes Antippen einer SHIFT-Taste löst ihre eigene Belegung aus (z. B. Pad-Modus wechseln).
- Encoder: `relative` (Werte um 1/127) und `relative64` (Werte um 63/65).
- 14-Bit-Regler (z. B. Pitch-Fader): Sendet ein Regler ein CC-Paar (CC n = grob, CC n+32 = fein), wird er als ein Element mit dem Modus `abs14` unter CC n gespeichert. Pitchbend wird ebenfalls erkannt. Liefert ein Regler nach 2 s kein eindeutiges Ergebnis, nimmt der Assistent die am häufigsten gesendete CC bzw. den Pitchbend.
- SHIFT-Schritte: Die SHIFT-Taste selbst wird nie als Element erfasst. Sendet der Controller mit SHIFT eine eigene Note, wird sie direkt gespeichert. Sendet er dasselbe wie ohne SHIFT, wartet der Assistent 3 s und speichert die Taste dann auf der SHIFT-Ebene der App (`shift+…`).
- Vorlagen mit fertiger Belegung (wie der Numark Mixtrack GO) bieten „Nur fehlende Elemente einrichten“ an: Der Assistent besucht dann nur die Schritte, die in der Vorlage noch leer sind. Schritte mit `skipHint` (beim GO: MAIN LEVEL und CUE LEVEL, die schon im Gerät wirken) gelten dabei als übersprungen.
- Demo-Modus (Numark): Beim Anstecken eines MIDI-Ausgangs, dessen Name „Mixtrack“ oder „Numark“ enthält, sendet die App `F0 7E 00 06 01 F7` (Demo beenden) und `F0 00 20 7F 03 01 F7` (Reglerstellungen abfragen). Dasselbe löst der Button „Demo-Modus beenden“ im Assistenten aus. Dafür fragt die App MIDI mit SysEx an; lehnt der Browser das ab, läuft alles andere ohne SysEx weiter. Für den Mixtrack GO ist der Befehl noch nicht bestätigt – Antworten des Controllers erscheinen in der Statuszeile („MIDI SysEx empfangen …“).
- Ohne Controller testen (nur im Dev-Modus): in der Browser-Konsole `webdjMidi([0x90, 11, 127])`.

