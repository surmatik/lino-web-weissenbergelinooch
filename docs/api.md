# HTTP-Schnittstellen

Die öffentlichen Routen liefern nur lesbare Daten. Express bedient alle Seiten und JSON-Routen aus [app.js](../app.js). Der vorgeschaltete [Nginx](../deploy/webcam-cache.conf) bedient die Bilder. Die Website benötigt im Browser keine API-Schlüssel.

## Seiten

| GET | Inhalt | Bei Ausfällen |
| --- | --- | --- |
| `/` | Letztes Bild und Aufnahmefolge | Bei DB-Ausfall bleibt der Eintrag für das letzte Bild |
| `/webcam?page=2` | Galerie, 24 Tage pro Seite | Ungültige Seiten werden begrenzt, DB-Fehler liefern 500 |
| `/wetter` | Wetter, Sensordaten und Tagesbahnen | 502 bei fehlender Prognose |
| `/himmel` | Interaktive 3D-Ansicht | Ohne Tagesdatei erscheint ein Fehlerhinweis |

## JSON

| GET | Ergebnis und Quelle | Cache und Fehler |
| --- | --- | --- |
| [`/api/status`](https://weissenberge.linoo.ch/api/status) | `location`, `timezone`, `temperature`, `temperatureSource`, `live`, `strip` und `fetchedAt` | Bildfolge 60 Sekunden, Prognose 5 Minuten. Fehlende Temperatur kann `null` sein |
| [`/api/himmel`](https://weissenberge.linoo.ch/api/himmel) | Aktuelle Datei `YYYY-MM-DD.json` in `SKY_DATA_DIR` | Schweizer Tageswechsel, `no-cache`, 503 ohne Datei |
| `/api/himmel/YYYY-MM-DD` | Tagesdaten für 2000 bis 2099 über den privaten Kalender | 400 bei ungültigem Datum, 429 ab sechs anderen offenen Tagen, 503 bei Ausfall oder nach 18 Sekunden. HTTP-Cache eine Stunde |
| [`/api/schnee`](https://weissenberge.linoo.ch/api/schnee) | `updated`, `stations` mit `code, name, altitude, at, cm` und `curve` mit Paaren aus Höhe und Farbanteil | 5 Minuten, 503 ohne Datei |
| [`/api/atmosphaere`](https://weissenberge.linoo.ch/api/atmosphaere) | `updated` in Millisekunden und `hourly` mit Zeit, Bewölkung in drei Höhenstufen, Temperatur, Taupunkt, Sichtweite und Wettercode | 5 Minuten HTTP, 1 Stunde im Server, bei Ausfall letzter Stand bis 6 Stunden, sonst 503 |

`start` und `end` der Himmelsdaten sind Unix-Sekunden. `sun` und `moon` enthalten `samples` je Minute, `events` und `visibleAtStart`. Ein Sample enthält Azimut, scheinbare Höhe und Sichtkante in Grad, beim Mond zusätzlich den beleuchteten Anteil in Prozent. Der Tag hat je nach Zeitumstellung 1’380, 1’440 oder 1’500 Minuten. Ein Ereignis mit `kind=edge` bezeichnet einen Kontakt des sichtbaren Scheibenrandes, `up` die Richtung. [Berechnung und Grenzen](sonne-mond.md)

## Bilder und Archiv

- `/webcam-bilder/webcam.jpg` und `latest.jpg` verweisen auf die letzte erfolgreiche Aufnahme. Der Server fragt per HEAD die Änderungszeit ab.
- `/webcam-bilder/raw/YYYY/MM/DD/HHMMSS.jpg` enthält das Original. `thumbs/` ersetzt `raw/` beim Vorschaubild.
- Ältere Aufnahmen verwenden den bisherigen Dateinamen und `thumbs/legacy/`. `WEBCAM_GALLERY_INDEX` ist ein JSON-Array der noch verfügbaren alten Dateinamen. `[]` schliesst nur alte Dateien aus.
- Der Cache ignoriert Zeitparameter im URL-Schlüssel. Bei Verbindungsproblemen kann er ältere Bilder liefern. `X-Webcam-Cache` zeigt den Cache-Status.
- `/himmel/relief.bin` wird bereits gzip-kodiert ausgeliefert. `buildings.gz` wird bei Bedarf im Browser entpackt. Beide Formate mit ihren jeweiligen Lesern synchron halten.

## Externe Quellen

Die Wetterseite nutzt [Open-Meteo](https://open-meteo.com/en/docs) mit `meteoswiss_icon_seamless` am Referenzpunkt der Bergstation. [lib/weather.js](../lib/weather.js) kombiniert Wind und Feuchte mit der Schattentemperatur. Bei fehlendem oder veraltetem Sensorexport bleibt die Prognose verfügbar. Die 3D-Atmosphäre nutzt separat die automatische Modellauswahl beim Haus. Wolkenformen und Talnebel sind räumliche Schätzungen.

[astronomy/snow.py](../astronomy/snow.py) liest die [SLF Measurement API](https://measurement-api.slf.ch/docs) und die [MeteoSchweiz-Station Elm](https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/elm/ogd-smn_elm_t_now.csv). Die Kurve beschreibt die Einfärbung des Geländes. Sie ist keine lokale Schneehöhenmessung am Haus. Die Daten werden auf dem Server aufbereitet. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) gilt für die verwendeten SLF- und Open-Meteo-Daten.

Die privaten Schreibzugriffe erfolgen über [Home Assistant](../deploy/homeassistant/README.md) und die [Pi-Aufnahme](webcam-pi-setup.md). Der Kalender akzeptiert intern ausschliesslich `GET /YYYY-MM-DD` auf `127.0.0.1:13006`.
