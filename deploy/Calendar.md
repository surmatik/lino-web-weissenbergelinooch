# Himmelsansicht

Die Route /himmel ist über «Himmel in 3D» in der Desktop- und Mobilnavigation erreichbar. Das Logo führt zurück zur Webcam. Die Seite bleibt mit noindex markiert. Es gibt keine Anmeldung. Das Modell enthält relative Koordinaten und markiert den Standort. Die Geländedaten dürfen daher nur verwendet werden, wenn der Standort öffentlich erkennbar sein darf.

Aus dem Projektordner mit der Python-Umgebung für das Geländeprofil bauen. astronomy/landscape.py liest ~/.cache/wb-terrain/skyline.json und die im Profil genannten GeoTIFF-Kacheln und erzeugt public/himmel/relief.bin. Die Datei ist bereits gzip-komprimiert und wird mit Content-Encoding gzip ausgeliefert. Die Achsen des Modells zeigen nach geografisch Ost und Süd. Das Modell enthält 641 × 641 Höhen und Kronenhöhen. Die gesonderte Sichtkante enthält 7200 Richtungen.

Die Tagesdaten für heute kommen wie bisher aus /api/himmel. Der zusätzliche Kalenderdienst läuft mit dem Bild weissenberge-sky:1 als Basis, nutzt dasselbe private Profil und berechnet andere Tage von 2000 bis 2099. Er ist nur auf dem Loopback des Hosts erreichbar. Für einen Profilwechsel Relief neu erzeugen, Kalendercontainer neu erstellen und statische Dateien aktualisieren. Nach Änderungen am Rechenkern auch das Kalenderimage neu bauen.

    docker build -t weissenberge-calendar:2 -f astronomy/Calendar.Dockerfile astronomy
    docker run -d --name weissenberge-calendar-v2 --restart always --network host --read-only --cap-drop ALL --security-opt no-new-privileges --cpus 0.85 --memory 180m -v /opt/weissenberge-web/sky/profile.json:/input/profile.json:ro weissenberge-calendar:2

WebGL 2 wird vorausgesetzt. Three.js r180 ist unter public/himmel zusammen mit seiner MIT-Lizenz lokal enthalten.

## Gebäude und Tagesbahnen

Mit der Python-Umgebung aus astronomy/requirements.txt im Projektverzeichnis `python astronomy/buildings.py` starten. Die vier CityGML-Kacheln von swissBUILDINGS3D 3.0 Beta werden per STAC ausgewählt und anhand der Prüfsumme validiert. Für den Umkreis von 2 km werden Dach- und Fassadenflächen trianguliert und in lokalen Dezimetern als public/himmel/buildings.gz bereitgestellt. Die Darstellung wird automatisch geladen und beeinflusst die astronomischen Berechnungen nicht. Bei einem Standortwechsel Kachelauswahl und Bezug zum Relief prüfen.

«Tagesbahnen» öffnet die orthografische Darstellung mit schematischem Kugelradius. Der Zoom von 0,5× bis 5× ist unabhängig vom Abstand in der Übersicht (60 bis 12’500 m). Die Linien folgen allen Minutenwerten des lokalen Tages. Gestrichelte Teile entsprechen den verdeckten Intervallen gemäss edge-Kontakten. Die Kurve endet mit dem letzten Minutenwert und wird nicht künstlich geschlossen.

## Schnee

Auf app-02 astronomy/snow.py nach /opt/weissenberge-web/snow.py und deploy/weissenberge-snow.{service,timer} nach /etc/systemd/system kopieren. Mit systemctl daemon-reload und systemctl enable --now weissenberge-snow.timer aktivieren. Der Timer läuft um 09:15 Europe/Zurich. Die beim ersten Einrichten einmalig erzeugte sky/days/snow.json wird über den /sky-Mount und /api/schnee für die 3D-Ansicht gelesen. Mindestens eine Station pro Höhenstufe ist erforderlich. Bei Fehlern bleibt die Datei erhalten. Nach 72 Stunden sowie für andere Kalendertage verwendet die Ansicht die saisonale Simulation.

## Ebenen im 3D-Modell

Im Projektordner mit der Python-Umgebung aus astronomy/requirements.txt der Reihe nach astronomy/atlas_fetch.py, astronomy/atlas_clip.py und astronomy/atlas_data.py ausführen. Der erste Schritt lädt die benötigten Shapefiles der swissTLM3D-Ausgabe 2026-02 aus dem ZIP über HTTP-Range und die Hipparcos-Tabelle I/239/hip_main (ESA 1997, CDS/VizieR) in ~/.cache/wb-layers. Mehrere GB freier Platz sind für die Rohdaten nötig. Der Export nutzt dasselbe Standortprofil wie landscape.py und schreibt public/himmel/swiss.png und hip.bin. Die im Shader verwendete asinh-Transformation und der Export müssen übereinstimmen. Bei einem Standortwechsel auch den LV95-Ausschnitt in atlas_clip.py, die Standortkonstanten in stars.js und die Wetterabfrage in lib/atmosphere.js prüfen.

Die beiden Schattenkarten verwenden die Shader-Chunks von Three.js r180. Nach Versionswechseln insbesondere die Direktbeleuchtung im Nahbereich und die Bergschatten prüfen. Die Wetterabfrage unter /api/atmosphaere wird bei Bedarf im Webprozess für eine Stunde gespeichert. Sie benötigt ausgehendes HTTPS zu api.open-meteo.com. Ohne Wetterdaten sind die Karten und der Sternenhimmel weiter nutzbar.

Für die optionale Ebene Bergnamen erzeugt python astronomy/peaks.py aus swissNAMES3D 2026 und dem Standort in skyline.json die Datei public/himmel/peaks.json. Nach einem Standortwechsel neu exportieren. Die Entfernung ist die horizontale geodätische Distanz vom Haus. Schatten und Sterne sind automatisch aktiv.
