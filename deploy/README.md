# Deployment

Die Vorlage für Linux trennt Web, Bildcache und Kalender von den beiden systemd-Aufgaben. Der Pi und Home Assistant laufen unabhängig. Die bestehenden Produktionscontainer wurden einzeln erstellt. Compose übernimmt solche Container nicht automatisch.

| Komponente | Eingang | Benötigte Daten |
| --- | --- | --- |
| TLS-Gateway ausserhalb des Projekts | HTTPS | Weiterleitung an die private Adresse des Bildcaches auf Port 3002 |
| Nginx | `CACHE_IP:3002`, `127.0.0.1:13002` | Tailscale-Verbindung zum Pi, Cache-Volume |
| Express | `127.0.0.1:13003` | DB-Lesezugang, Tagesdateien, Galerieindex, optionale Sensorwerte |
| Kalender | `127.0.0.1:13006` | Privates Profil, beim Start eingelesen |
| Raspberry Pi | `PI_BIND:8081` | Rohbilder und Vorschaubilder |
| Home Assistant | bestehende Installation | DB-Rolle für den Zeitplan, Temperatursensoren |

## 1. Datenbank und Geräte

Auf einer **neuen** PostgreSQL-Datenbank [schema.sql](../database/schema.sql) als Eigentümer ausführen. Die Standardzeit ist 08:00 bis 17:00 Uhr. Die Datei setzt vorhandene Zeitfenster nicht zurück und ersetzt keine Migration eines abweichenden Schemas.

```sh
psql -v ON_ERROR_STOP=1 -d weissenberge -f database/schema.sql
```

Drei getrennte Login-Rollen in der Datenbankverwaltung anlegen. Beispiel für die Rechte bei den unten genannten Rollennamen, zusätzlich zu CONNECT und USAGE auf das Schema.

```sql
GRANT SELECT ON public.webcam1 TO webcam_reader;
GRANT INSERT, DELETE, SELECT ON public.webcam1 TO webcam_capture;
GRANT USAGE ON SEQUENCE public.webcam1_id_seq TO webcam_capture;
GRANT SELECT ON public.webcam_schedule TO webcam_capture, webcam_schedule_editor;
GRANT UPDATE (start_time, end_time) ON public.webcam_schedule TO webcam_schedule_editor;
```

Für neue Aufnahmen muss die Pi-Datenbanksitzung UTC verwenden. Die Tabelle speichert Zeitstempel ohne Zeitzone, alte Bildnamen haben Schweizer Ortszeit. Bei einem Umzug Datenbank, Bilder, alte Vorschaubilder und den Index gemeinsam sichern und wiederherstellen.

- [Pi einrichten](../docs/webcam-pi-setup.md)
- [Home Assistant einrichten](homeassistant/README.md)

## 2. Webhost vorbereiten

Als Administrator im Checkout auf einem Linux-Host mit Docker Compose, systemd und Python ab 3.10 arbeiten. Die Beispiele nutzen die Pfade der gelieferten Units. Die Adresse des Pi muss auf dem Host auflösbar sein. Für den Cache kann `PI_HOST` direkt seine private Tailscale-IP enthalten.

```sh
root=/opt/weissenberge-web
install -d -m 755 "$root/sky/days"
install -d -m 755 /opt/docker/homeassistant/config/weissenberge/public-weather
test -f "$root/runtime.env" || install -m 600 deploy/runtime.env.example "$root/runtime.env"
test -f "$root/gallery-legacy.json" || printf '[]\n' > "$root/gallery-legacy.json"
cp -n deploy/.env.example deploy/.env
```

In `runtime.env` die Zugangsdaten des Lesers setzen. In `deploy/.env` die lokale Tailscale-Adresse als `CACHE_IP` und die Pi-Adresse als `PI_HOST` setzen. Der Standard bindet den Cache nur an Loopback. Den öffentlichen HTTPS-Zugang und das private Netz verwaltet die Infrastruktur separat. Bei einem alten Archiv statt des leeren Arrays die geprüfte Dateiliste verwenden. Der Webprozess läuft als Benutzer `node` und braucht Leserechte auf den gemounteten öffentlichen Dateien.

## 3. Tagesdaten und Schnee

Das [private Horizontprofil erzeugen](../docs/sonne-mond.md) oder aus der privaten Sicherung übernehmen. `PROFILE` auf die fertige `skyline.json` setzen. Das vorhandene Profil vor einem Austausch sichern. Bei einer Neuinstallation einmalig ausführen.

```sh
install -m 600 "${PROFILE:?Pfad zur skyline.json fehlt}" /opt/weissenberge-web/sky/profile.json
docker build -t weissenberge-sky:1 astronomy
install -m 644 astronomy/snow.py /opt/weissenberge-web/snow.py
install -m 644 deploy/weissenberge-*.service deploy/weissenberge-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now weissenberge-sky.timer weissenberge-snow.timer
systemctl start weissenberge-sky.service
systemctl start weissenberge-snow.service
```

Der erste Timer erstellt heute und zwei Folgetage um 00:05 Uhr und nach dem Booten. Der zweite holt um 09:15 Uhr die Schneewerte. Beide verwenden Europe/Zurich. Bei ungenügender Stationsabdeckung bleibt die letzte gültige Datei bestehen. [Details und Datenexport](Calendar.md)

## 4. Start und Kontrolle

Nur bei freien Ports starten. Für eine Migration zuerst die laufenden Container, ihre Images, Mounts, Netzwerke und Neustartregeln dokumentieren und ein Wartungsfenster wählen. Einen bestehenden Stack und die Compose-Vorlage nie gleichzeitig auf dieselben Ports legen. Der Cache nutzt das namentlich festgelegte Volume `weissenberge-image-cache`.

```sh
cd deploy
docker compose config -q
docker compose build calendar
docker compose build web
docker compose up -d --wait
docker compose ps
./check.sh
```

Neue Builds verwenden den Paketnamen `ghcr.io/surmatik/lino-web-weissenbergelinooch`. Ein vorhandener Verweis auf `webseite-weissenberge` folgt den neuen Builds erst nach einer expliziten Umstellung.

Für ein bereits veröffentlichtes Webimage `WEB_IMAGE=ghcr.io/surmatik/lino-web-weissenbergelinooch:sha-<vollständige-commit-id>` in `deploy/.env` setzen und anstelle von `docker compose build web` den Befehl `docker compose pull web` verwenden. Der Kalender wird separat aus dem Checkout gebaut. GitHub Actions veröffentlicht das Webimage und verändert keine laufenden Dienste.

## 5. Update und Rückkehr

1. Vor dem Wechsel den bisherigen Commit und das exakte Webimage festhalten. `docker compose images` zeigt die Zuordnung. Für den Rückweg ein unveränderliches Tag oder einen Digest behalten.
2. Neues `WEB_IMAGE` setzen. In `deploy/` zuerst `docker compose pull web`, dann `docker compose up -d --no-deps --wait web` ausführen. `./check.sh` und die öffentliche Website prüfen.
3. Bei Fehlern das vorherige `WEB_IMAGE` wieder eintragen und Schritt 2 wiederholen. Den Cache und die Archivdaten behalten.
4. Bei Änderung des Rechenkerns Tagesimage und Kalender neu bauen. Nach Austausch der Profildatei den Kalender mit `docker compose up -d --force-recreate calendar` neu erstellen und die Tagesberechnung starten. Bei geänderten Nginx-Vorlagen `docker compose up -d --force-recreate cache` ausführen.
5. Für die Ursachenanalyse `docker compose logs --tail 80 web calendar cache` sowie `journalctl -u weissenberge-sky.service -u weissenberge-snow.service -n 50` verwenden. Keine Zugangsdaten oder ungefilterten Umgebungsvariablen in Tickets kopieren.
