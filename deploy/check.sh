#!/usr/bin/env bash
# Read-only probes through the same gateway as the browser.
set -euo pipefail
base="${1:-http://127.0.0.1:13002}"
base="${base%/}"
for route in / /webcam /wetter /himmel /api/status /api/himmel /api/atmosphaere /api/schnee; do
  printf '%-26s' "$route"
  curl --max-time 25 -fsS -o /dev/null -w '%{http_code}\n' "$base$route"
done
printf '%-26s' /webcam-bilder/webcam.jpg
curl --max-time 12 -fsSI -o /dev/null -w '%{http_code}\n' "$base/webcam-bilder/webcam.jpg"
day=$(TZ=Europe/Zurich date -d tomorrow +%F)
curl --max-time 25 -fsS -o /dev/null -w 'Kalender                  %{http_code}\n' "$base/api/himmel/$day"
