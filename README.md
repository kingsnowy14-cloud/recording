# REC Studio — Windows 10/11

REC Studio ist eine installierbare Windows-Desktop-App (Electron) für Bildschirm-, Fenster- und Audioaufnahmen.

## Funktionen
- Monitor- und Fensteraufnahme
- Mikrofon und optionaler Desktop-Ton
- Bereichsaufnahme mit Koordinaten-Ausschnitt
- Aufnahme starten/stoppen (Standard: **F8**)
- Replay-Clip aus dem laufenden Aufnahme-Puffer speichern (Standard: **F9**)
- App anzeigen (Standard: **F10**)
- Fenster schließen blendet die App in den Infobereich aus; Beenden über das Tray-Menü
- Clips werden lokal erzeugt und als WebM heruntergeladen

## Windows-Installer herunterladen
Bei jedem passenden Push auf `main` baut GitHub Actions einen Windows-Installer:
1. Repository → **Actions**
2. **Build Windows installer** öffnen
3. Den neuesten erfolgreichen Lauf wählen
4. Unter **Artifacts** `REC-Studio-Windows-Installer` herunterladen und ZIP entpacken
5. Die enthaltene `.exe` starten und installieren

Der Installer wird auf GitHub Actions für Windows erstellt. Railway hostet die Web-Vorschau, ist aber nicht erforderlich, um die Desktop-App zu verwenden.

## Lokal entwickeln
Benötigt Node.js 22 oder neuer:
```bash
npm install
npm start
npm run dist
```

## Hinweise
- Die Replay-Funktion puffert die letzten Sekunden während eine Aufnahme läuft. F9 exportiert den Puffer.
- Die Bereichsauswahl wird derzeit über Pixelkoordinaten eingegeben.
- Aufnahmen bleiben lokal auf dem PC. Bildschirm- und Audioaufnahmen können sensible Inhalte enthalten; beachte die Zustimmung aller Beteiligten.
