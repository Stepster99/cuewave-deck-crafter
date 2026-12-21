# Welcome to your Lovable project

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
- `electron:dev` und `electron:build` laden Electron bzw. electron-builder beim ersten Aufruf per `npx`.
- `electron:build` bricht vor dem Packen ab, wenn `dist/client/_shell.html` oder die Assets fehlen (`electron/check-build.cjs`) – so entsteht kein leerer Installer. Der Ausgabeordner `dist/client` ist in `vite.config.ts` (`nitro.output`) festgelegt.
- Ziele: Windows (NSIS-Installer), macOS (DMG), Linux (AppImage) – jeweils auf dem passenden Betriebssystem bauen. Die Pakete sind unsigniert.
- MIDI (inkl. SysEx), Audio-Geräte und die Ausgangswahl sind in `electron/main.cjs` ohne Rückfrage freigegeben.
- Bibliothek und MIDI-Zuweisungen hängen an der lokalen Adresse; der Port leitet sich aus dem Produktnamen „WebDJ Pro“ ab – den Namen daher nicht ändern.

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS
