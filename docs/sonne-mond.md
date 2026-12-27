# Sonne und Mond in Weissenberge

## Standort und Gelände

Die private Datei `site.json` ausserhalb des Webprojekts enthält numerische Werte für `lat` und `lon` (WGS84), optional `elevation` in Metern über Meer, `eye` (Standard 1,7 m), `radius` in Metern (hier 24000), `pressure` in hPa und `temperature` in °C. Ohne Höhenangabe wird die Geländehöhe am Standort verwendet. In Produktion liegt die Eingabe im WSL-Verzeichnis `~/.cache/wb-terrain/`.

Mit Python 3.12 im Projektverzeichnis ausführen.

```sh
python3 -m venv ~/.cache/wb-astro
. ~/.cache/wb-astro/bin/activate
pip install -r astronomy/requirements.txt
python astronomy/terrain.py ~/.cache/wb-terrain/site.json ~/.cache/wb-terrain/profile.json
python astronomy/skyline.py prepare
python astronomy/skyline.py build
python -m unittest discover -s astronomy
```

Das Programm fragt die [STAC-Sammlung swissALTI3D](https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items) mit räumlichem Filter und Folgeseiten ab. Es wählt pro Kachel das neueste Jahr mit 2-m-Raster, prüft die SHA-256-Prüfsumme und speichert die GeoTIFF-Dateien lokal. Nur bei Änderungen an Eingabe, Profilversion oder Datenbestand wird das Profil neu berechnet. Fehlende Werte auf Sichtstrahlen brechen die Berechnung ab. Ein vorhandenes Profil bleibt bei Fehlern verfügbar.

Im Basisprofil für 3600 geografische Richtungen werden geodätische Punkte im Abstand von 250 m in LV95 umgerechnet. Dazwischen werden die Rasterpositionen metrisch interpoliert und Höhen bilinear an den Pixelzentren abgetastet. Der grösste Winkel `atan2(h - h0 - d²/(2 R_eff), d)` bestimmt den Horizont. Dabei ist `R_eff = 6371000 / (1 - 0.13)`. Pro Richtung speichert das private Profil Winkel, Entfernung und Geländehöhe. 
## Sichtbarer Horizont

`skyline.py prepare` berechnet aus denselben Gelände-Kacheln 7200 Richtungen (0,05°) in `ridge.json`. `skyline.py build` ergänzt ab 50 m das 0,5-m-Raster swissSURFACE3D von swisstopo. Im Nahbereich zählt ausschliesslich der Boden, damit Haus und nahe Bäume den standortübergreifenden Wert nicht verfälschen. Bis 5 km werden alle Oberflächenkacheln entlang der Strahlen geladen, weiter bis 24 km nur Kacheln, deren Gelände mit 70 m Zuschlag den Horizont erreichen könnte. Dieser Zuschlag dient nur zur Auswahl. Für jeden Winkel gilt das Maximum aus Gelände und gemessener Oberfläche. Das private Ergebnis `~/.cache/wb-terrain/skyline.json` wird auf app-02 als `profile.json` installiert. Die Tagesdatei enthält zusätzlich unter `sun.terrain` und `moon.terrain` die reinen Geländewinkel. Der Kontakt zählt, sobald ein Rand sichtbar wird. Wolken und Lücken im Laub werden nicht modelliert.

## Tagesberechnung und Betrieb

Der Python-Container benötigt nur PyEphem. Der systemd-Timer startet die Berechnung nach dem Booten und täglich um 00:05 Uhr Schweizer Zeit. Heute und die beiden Folgetage werden als JSON vorbereitet. Der Dienst verwendet das Profil und den Änderungszeitpunkt des Skripts, um vorhandene Resultate wiederzuverwenden. Bei einem Austausch des Profils die neue Datei mit aktuellem Änderungszeitpunkt installieren und den Dienst starten.

```sh
docker build -t weissenberge-sky:1 astronomy
install -d -m 755 /opt/weissenberge-web/sky/days
install -m 600 skyline.json /opt/weissenberge-web/sky/profile.json
install -m 644 deploy/weissenberge-sky.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now weissenberge-sky.timer
systemctl start weissenberge-sky.service
```

Beim Start des Webcontainers `-v /opt/weissenberge-web/sky/days:/sky:ro -e SKY_DATA_DIR=/sky` ergänzen. Express liefert über `/api/himmel` ausschliesslich den aktuellen Zürcher Kalendertag aus. Die Webansicht aktualisiert die Position aus Minutenwerten, lädt um Mitternacht neu und blendet bei fehlendem Tagesdatensatz einen Hinweis ein. Ein bestimmtes Datum lässt sich separat berechnen.

```sh
python astronomy/sky.py profile.json /tmp 2026-12-25
```

## Sichtbarkeit und Genauigkeit

PyEphem berechnet topozentrische Positionen in UTC mit temperatur- und druckabhängiger Lichtbrechung. Die Standardwerte sind 0 °C und Standardluftdruck auf Beobachtungshöhe. Die astronomische Referenz ist der obere Rand am waagrechten Horizont. 49 vertikale Schnitte durch die scheinbare Scheibe werden mit dem winkelinterpolierten Bergprofil verglichen. Der höchste freie Punkt, der Mittelpunkt und der niedrigste freie Punkt bestimmen die drei Kontakte. Die Tagesgrenzen stammen aus Europe/Zurich, einschliesslich 23- und 25-Stunden-Tagen. Das Verfahren sucht alle fünf Sekunden nach Vorzeichenwechseln und verfeinert diese bis auf eine Sekunde. Extrem kurze Kontakte können zwischen zwei Stichproben liegen. Die Sekundenzahl beschreibt die Rechenauflösung. Reale Zeitpunkte können durch Höhenfehler, Refraktion oder Verdeckung um Minuten abweichen.
