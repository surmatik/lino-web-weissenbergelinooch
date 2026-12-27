# Home Assistant

Die Integration läuft im vorhandenen Home Assistant. Sie liest und speichert das Aufnahmefenster über PostgreSQL und veröffentlicht Messwerte in einer separaten Datei. Die Website benötigt keinen Zugang zur Home-Assistant-API.

1. Das Verzeichnis `/config/weissenberge/public-weather` mit Schreibrecht für Home Assistant anlegen. `webcam_schedule.py`, `export_temperature.py` und `weissenberge_webcam.yaml` nach `/config/weissenberge/` kopieren. In der Python-Umgebung von Home Assistant muss `import psycopg2` funktionieren.
2. `/config/.weissenberge-db.json` ausserhalb des Repos mit den Schlüsseln `host`, `port`, `dbname`, `user` und `password` anlegen. Nur dem Dienstbenutzer Zugriff geben. Die dedizierte Rolle braucht die [Zeitplanrechte](../README.md).
3. Die drei Sensor-IDs im [Paket](weissenberge_webcam.yaml) mit den Entitäten vor Ort abgleichen. Das Paket beim bestehenden Abschnitt `homeassistant.packages` ergänzen.
4. Konfiguration prüfen und Home Assistant neu starten. Für einen Tab im Hauptdashboard nur den Eintrag unter `views` aus [dashboard.yaml](dashboard.yaml) an die vorhandenen Ansichten anhängen. Das gesamte Dokument beschreibt ein separates Dashboard.

```yaml
homeassistant:
  packages:
    weissenberge_webcam: !include weissenberge/weissenberge_webcam.yaml
```

Im Home-Assistant-Container liest `python3 /config/weissenberge/webcam_schedule.py` das aktuelle Zeitfenster. Der Speichern-Button schreibt die beiden Zeiten. Der Pi berücksichtigt sie beim nächsten Viertelstundentermin mit `WEBCAM_SCHEDULE_FROM_DB=1`.

`export_temperature.py` ersetzt `public-weather/temperature.json` atomar. Der Webcontainer bekommt nur dieses Verzeichnis lesend. Bei einem Export älter als 15 Minuten oder Einzelmessungen älter als drei Stunden verwirft die Anwendung die betroffenen Daten. Dann greift sie auf die Wetterprognose zurück. Die geschützte Datenbankkonfiguration gehört nie in das Exportverzeichnis.
