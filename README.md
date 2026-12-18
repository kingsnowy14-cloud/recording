# REC / Studio

Browserbasierte Recording-App für Audio- und Bildschirmaufnahmen. Läuft vollständig lokal im Browser; Aufnahmen werden nicht an einen Server übertragen.

## Lokal starten

```bash
docker build -t rec-studio .
docker run -p 8080:8080 rec-studio
```

Auf Railway als Dockerfile-Service deployen. Audioaufnahme und Bildschirmaufnahme benötigen einen aktuellen Browser und HTTPS (Railway Domain).
