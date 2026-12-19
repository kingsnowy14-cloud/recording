# KingSnowy Recording (KSR) — Windows 10/11

Installierbare Windows-Desktop-App für Bildschirm-, Fenster-, Bereichs- und Audioaufnahmen.

## Funktionen
- Monitor- und Fensteraufnahme sowie Bereichsausschnitt per Koordinaten
- Mikrofon und gemeinsamer Desktop-/Fensterton getrennt aktivierbar
- Zentrales Audio-Mischpult: Master-Mute, Mikrofon-/Desktop-Mute, Lautstärkeregler und Audio-Presets
- Audio-only-Aufnahme (Mikrofon und/oder Desktop-Audio)
- Instant Replay (5–180 Sekunden) als kontinuierlicher Hintergrundpuffer – Clips per F9 auch ohne gestartete Videoaufnahme
- Pause/Fortsetzen, PNG-Screenshots und lokale Medienbibliothek
- Globale Hotkeys (F8 Aufnahme, F9 Replay, F10 App anzeigen)
- Tray-Modus, Update-Prüfung, Download und Installation
- Windows-Installer mit NSIS und electron-updater

## Audio-Grenzen dieses Builds
Mikrofon und gemeinsamer Desktop-Audiomix werden getrennt verarbeitet und im App-Mixer zusammengeführt. Einzelne Windows-Prozesse wie Spiel, Discord oder Browser sowie deren Audiostreams/Stimmen sind noch nicht unabhängig isolierbar. Dafür wird ein nativer Windows-Prozess-Loopback-Capture benötigt; die Oberfläche weist diese Grenze ausdrücklich aus.

## Dateien
- Videos: `Videos\\KingSnowy Recording\\Clips`
- Screenshots: `Pictures\\KingSnowy Recording\\Screenshots`
Alle Medien bleiben lokal auf dem PC.

## Entwicklung
Node.js 22 oder neuer:
```bash
npm install
npm start
npm run dist
```

Der Windows-Installer wird durch GitHub Actions für Windows erstellt und als GitHub Release veröffentlicht. Railway hostet nur die REC-Webdienste und ist für die Desktop-Aufnahme nicht erforderlich.
