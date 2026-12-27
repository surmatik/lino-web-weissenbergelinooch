# Raspberry Pi einrichten

Der Pi betreibt die USB-Kamera, das Bildarchiv und einen Nginx für den privaten Bildabruf. Er braucht Zugriff auf PostgreSQL. Die Website und der öffentliche Bildcache laufen auf dem Webhost.

## Erstinstallation

Raspberry Pi OS mit systemd und Python ab 3.10 verwenden. Der Benutzer und die Pfade in den [Units](../pi-webcam/systemd/) müssen zur Maschine passen. Bei geänderten Werten auch Installer und Nginx anpassen. Das Installationsskript aus einem separaten Checkout starten.

```sh
cd pi-webcam
sudo ./install.sh
sudoedit /opt/weissenberge-webcam/.env
sudo systemctl enable --now webcam-capture.timer webcam-retention.timer
systemctl list-timers 'webcam-*'
```

Die [Vorlage](../pi-webcam/.env.example) beschreibt Kamera und Datenbank. Für den Pi eine eigene Rolle mit [Aufnahmerechten](../deploy/README.md) verwenden. Mit `WEBCAM_SCHEDULE_FROM_DB=1` gilt der [Zeitplan aus Home Assistant](../deploy/homeassistant/README.md). Ohne diese Einstellung gelten 08:00 bis 17:00 Uhr einschliesslich. Die Timer laufen zur lokalen Systemzeit, daher Europe/Zurich prüfen. Doppelte Cronjobs vor der Umstellung deaktivieren.

## Bildserver

Für eine neue Docker-Installation `PI_BIND` auf die Tailscale-IP des Pi setzen. `LEGACY_WEB_ROOT` kann auf ein vorhandenes Verzeichnis mit `webcam/` für alte Archivbilder zeigen. Ohne alte Bilder genügt ein leeres Verzeichnis. Eine bestehende Nginx-Installation kann weitere Dienste bedienen. Vor dem Einsatz prüfen, ob Port 8081 bereits belegt ist.

```sh
# Im Ordner pi-webcam, nachdem PI_BIND in der Shell exportiert wurde
mkdir -p legacy
docker compose config -q
docker compose up -d
docker compose exec nginx nginx -t
curl -fsSI "http://$PI_BIND:8081/webcam/webcam.jpg"
```

Alternativ die [Nginx-Regeln](../pi-webcam/nginx/weissenberge-webcam.conf) in den bestehenden Server aufnehmen. `/var/lib/webcam` im Container unter demselben Pfad schreibgeschützt einbinden, damit die Symlinks aufgelöst werden. Vor der ersten Aufnahme ist ein 404 möglich.

## Aufnahme und Bereinigung

- `capture.py --scheduled` prüft alle 15 Minuten das Zeitfenster. Bei einem Datenbankausfall gilt der letzte lokale Zeitplan, sonst das Standardfenster. Ein Aufruf ohne `--scheduled` nimmt auch ausserhalb des Fensters ein Bild auf.
- `fswebcam` erfasst standardmässig 1’280 × 720 Pixel mit acht Frames. FFmpeg misst die Helligkeit im unteren Bildbereich. Bei Überbelichtung prüft das Skript Aufnahmen mit geringerer Gegenlichtkorrektur.
- Originale liegen in `raw/YYYY/MM/DD/HHMMSS.jpg`, Vorschaubilder in `thumbs/`. `latest.jpg` und `webcam.jpg` zeigen auf die letzte Aufnahme. PostgreSQL speichert den relativen Originalpfad.
- `retention.py` läuft um 03:00 Uhr. Der aktuelle Tag bleibt vollständig. Für ältere Tage bleibt die Aufnahme am nächsten zu 12 Uhr erhalten, zusätzlich das Ziel des aktuellen Bildlinks. Betroffene Datenbankeinträge werden vor dem Löschen der Dateien entfernt.

## Diagnose

```sh
journalctl -u webcam-capture.service -n 40
journalctl -u webcam-retention.service -n 40
readlink -f /var/lib/webcam/latest.jpg
```

Vor manueller Bereinigung Datenbank und Bildverzeichnisse gemeinsam sichern. Die Protokolle unter `/var/lib/webcam/logs/` helfen, USB-Probleme, Bildverarbeitung und fehlende DB-Rechte zu unterscheiden.
