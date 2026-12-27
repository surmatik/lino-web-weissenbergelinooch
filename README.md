# Webcam Weissenberge

[Webcam](https://weissenberge.linoo.ch/) · [Galerie](https://weissenberge.linoo.ch/webcam) · [Wetter](https://weissenberge.linoo.ch/wetter) · [Himmel in 3D](https://weissenberge.linoo.ch/himmel)

Die Webcam zeigt den Blick von den Weissenbergen ins Sernftal. Ein Raspberry Pi fotografiert im eingestellten Zeitfenster alle 15 Minuten. Die Website zeigt die letzte Aufnahme, spielt den Tagesverlauf ab und wählt für die Galerie pro Schweizer Kalendertag das Bild aus, das 12 Uhr am nächsten liegt.

In der 3D-Ansicht lassen sich die Sonnen- und Mondbahnen vom Haus aus erkunden. Die berechneten Auf- und Untergänge berücksichtigen die Bergsilhouette sowie Bewuchs und Gebäude ab 50 Metern Entfernung. Die Wetterseite kombiniert regionale Prognosen mit Messwerten aus Home Assistant.

## Schnellstart

Node.js 24 und npm im Projektverzeichnis verwenden.

```sh
npm ci
cp -n .env.example .env
npm test
npm start
```

Unter [localhost:3000](http://127.0.0.1:3000) öffnet sich die Webcam. `npm run dev` startet den Server mit automatischem Neustart. Die Vorlage bezieht Bilder über den öffentlichen Cache. Für die Webtests sind weder Kamera noch Datenbank oder externe APIs erforderlich.

| Funktion | Was lokal zusätzlich gebraucht wird |
| --- | --- |
| Galerie und letzte Aufnahmen | PostgreSQL mit [Schema](database/schema.sql), passenden Bildpfaden und `DB_*` in der lokalen `.env` |
| Wetter | Internet für Open-Meteo, optional der [Sensor-Export](deploy/homeassistant/) |
| 3D und astronomische Zeiten | WebGL 2 und eine Tagesdatei unter `sky-data/` |
| Freie Datumswahl | Kalenderdienst auf `127.0.0.1:13006` mit privatem Horizontprofil |
| Regionaler Schnee | `sky-data/snow.json`, sonst saisonale Darstellung |

Die heute öffentlich bereitgestellten Tagesdaten reichen für eine lokale Vorschau. Am nächsten Schweizer Kalendertag den Abruf wiederholen. Die Dateien bleiben ausserhalb von Git.

```sh
mkdir -p sky-data
day=$(TZ=Europe/Zurich date +%F)
curl -fsS https://weissenberge.linoo.ch/api/himmel -o "sky-data/$day.json"
curl -fsS https://weissenberge.linoo.ch/api/schnee -o sky-data/snow.json
```

## Wie die Daten zur Website kommen

```mermaid
flowchart TD
  Camera["USB-Kamera"] --> Pi["Raspberry Pi · Aufnahme und Archiv"]
  Pi -->|Bildpfade und Zeitstempel| DB[("PostgreSQL")]
  HA["Home Assistant"] -->|Aufnahmezeiten| DB
  DB -->|Zeitfenster| Pi
  Pi -->|JPEG über Tailscale| Cache["Nginx · Bildcache"]
  DB -->|Galerie und Zeitraffer| Web["Express und EJS"]
  HA -->|Temperatur und Feuchte| Web
  Forecast["Open-Meteo"] -->|Wetter und Atmosphäre| Web
  Stations["SLF und MeteoSchweiz"] -->|tägliche Schneeschätzung| Web
  Profile["swisstopo · Horizontprofil"] --> Sky["PyEphem · Tagesdateien und Kalender"]
  Sky --> Web
  Web -->|Seiten, JSON und 3D-Daten| Cache
  Cache --> Browser["Browser · WebGL und Canvas"]
```

Der Bildcache entlastet die WLAN-Verbindung zum Pi. Die Website liest den Sensor-Export und die Tagesdateien über schreibgeschützte Verzeichnisse. Der Browser berechnet Perspektive, Sterne und Schatten. Das Umschalten der Kartenebenen verändert die astronomischen Zeiten nicht.

## Wegweiser

| Aufgabe | Einstieg |
| --- | --- |
| Seiten, JSON-APIs und Fehlerfälle | [API-Referenz](docs/api.md) · [app.js](app.js) · [lib](lib/) |
| Oberfläche und 3D | [EJS-Vorlagen](views/) · [Browsercode](public/js/) · [3D-Module](public/himmel/) |
| Betrieb, Aktualisierung und Rückkehr zu einer früheren Version | [Deployment](deploy/README.md) · [Compose](deploy/compose.yaml) |
| Kamera und Aufbewahrung | [Pi einrichten](docs/webcam-pi-setup.md) · [Pi-Quellcode](pi-webcam/) |
| Zeitfenster und Sensoren | [Home Assistant](deploy/homeassistant/README.md) |
| Sonnen- und Mondberechnung | [Rechenverfahren](docs/sonne-mond.md) · [Python](astronomy/) |
| Gelände, Gipfel, Gebäude, Sterne und Schnee | [3D-Daten erzeugen](deploy/Calendar.md) |
| Änderungen mit KI-Unterstützung | [AGENTS.md](AGENTS.md) |

## Tests und Veröffentlichung

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r astronomy/requirements.txt
python -m unittest discover -s astronomy
```

[GitHub Actions](.github/workflows/publish-ghcr.yaml) prüft Pull Requests und Änderungen auf `main`. Nach erfolgreichen Prüfungen auf `main` wird das Webimage mit Commit-ID und `latest` in GHCR veröffentlicht. Die Aktualisierung des Servers ist ein eigener Schritt.

## Daten und Lizenzen

- [swisstopo](https://www.swisstopo.admin.ch/) liefert swissALTI3D, swissSURFACE3D Raster, swissBUILDINGS3D 3.0 Beta, swissTLM3D und swissNAMES3D.
- [ESA Hipparcos 1997 über CDS/VizieR](https://cdsarc.cds.unistra.fr/viz-bin/cat/I/239) liefert die Sternpositionen. Die Darstellung nutzt [Three.js mit MIT-Lizenz](public/himmel/three-LICENSE.txt).
- [Open-Meteo](https://open-meteo.com/), [MeteoSchweiz](https://www.meteoschweiz.admin.ch/) und das [WSL-Institut für Schnee- und Lawinenforschung SLF](https://www.slf.ch/) liefern Wetter- und Schneewerte. Hinweise zur Verarbeitung stehen in der [API-Referenz](docs/api.md).

Das Repository ist öffentlich. Die 3D-Ansicht zeigt den Standort erkennbar. Zugangsdaten, Originalbilder, Datenbankinhalte, private Geländeprofile und laufende Sensordaten gehören in die jeweilige Betriebsumgebung.
