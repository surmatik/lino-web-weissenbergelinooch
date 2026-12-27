# Arbeiten an der Webcam Weissenberge

## Vor der Änderung

- Lies [README.md](README.md) und die zum Auftrag passende Anleitung. Prüfe `git status -sb`, `git diff` und `git diff --cached`. Bewahre parallele Änderungen, auch solche von Antigravity.
- Die Website ist öffentlich. Schreibe Texte in Schweizer Standarddeutsch mit «ss». Prüfe bei UI-Änderungen auch eine schmale Smartphone-Ansicht. Die Startansicht des 3D-Modells ist «Vom Haus».
- Lokale Dateien wie `.env`, `runtime.env`, `site.json`, `skyline.json`, Sensor-Exporte, Archive und DB-Dumps bleiben privat. Zeige keine Token oder Passwörter in Ausgaben. Behandle alles unter `public/` als frei abrufbar.

## Zuständigkeiten und Invarianten

| Änderung | Wo prüfen |
| --- | --- |
| HTTP, Galerie, Cache | `app.js`, `lib/frames.js`, `database/db.js`, `deploy/webcam-cache.conf` und [API-Vertrag](docs/api.md). URLs für den Browser dürfen relativ sein, HEAD-Abfragen auf dem Server brauchen eine absolute URL. |
| Kamera | `pi-webcam/`. Manuelle Aufnahmen schreiben ins Archiv. Retention löscht echte Dateien und Datenbankzeilen. Für Tests isolierte Verzeichnisse und Testdaten verwenden. |
| Zeiten und Wetter | `deploy/homeassistant/`, `lib/weather.js`, `lib/atmosphere.js`, `astronomy/snow.py`. Ausfälle dürfen den letzten gültigen Stand nicht zerstören. |
| Sonne und Mond | `astronomy/sky.py` für Tagesdatei und Kalender. Prüfe Sommerzeit und Winterzeit. Standort, Geländekante, Auge und Lichtbrechung beeinflussen die Ergebnisse. |
| 3D | `views/himmel.ejs` und `public/himmel/`. Koppel Module und Dateiformate an ihre Exporte in `astronomy/`. Bei geänderten Browsermodulen auch die Versionsparameter der Importkette aktualisieren. |

Die Galerie wählt pro Zürcher Datum die Aufnahme am nächsten zu 12:00 Uhr. Das Archiv hat UTC-Zeitstempel für `raw/` und lokale Zeitstempel für alte Dateinamen. Die Tagesberechnung verwendet Unix-Sekunden und Europe/Zurich. Ein Kalendertag hat nicht immer 24 Stunden. Modellierte Schnee- und Wolkenflächen beeinflussen die astronomischen Kontakte nicht.

## Prüfung und Übergabe

1. `npm ci` und `npm test` mit Node 24 ausführen. Python-Umgebung wie in der README einrichten und `python -m unittest discover -s astronomy` ausführen.
2. Bei Browseränderungen im echten Browser prüfen. Für 3D WebGL 2 verwenden, auf Konsolenfehler achten und Datum, Wiedergabe, Gesten und Ebenenauswahl kontrollieren. Für die lokale Tagesdatei siehe Schnellstart. Bei Pi-Änderungen zusätzlich `bash -n pi-webcam/install.sh` und `python -m compileall -q pi-webcam`.
3. Für Compose `docker compose -f deploy/compose.yaml config -q` mit vorhandener Konfiguration und `docker compose -f pi-webcam/compose.yaml config -q` verwenden. Vollständige Compose-Ausgaben können Secrets enthalten.
4. Aktualisiere passende Dokumentation und prüfe `git diff --check` sowie alle zu veröffentlichenden Dateien. Halte zusammengehörende Änderungen in eigenen Commits. Ein Push auf `main` startet die Veröffentlichung in GHCR.
5. Ein Push ist kein Produktionswechsel. Ändere laufende Dienste, Aufnahmeeinstellungen und externe Dokumentation nur im Rahmen des konkreten Auftrags. Befolge für eine Freigabe [deploy/README.md](deploy/README.md) und prüfe nachher die tatsächlich ausgelieferte Version. Nenne ungetestete Bereiche ausdrücklich.
