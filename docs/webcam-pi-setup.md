# Weissenberge Pi Webcam Capture

Backend that runs on **lino-home-weissenberge-pi-webcam-01** (Raspberry Pi OS).
Replaces the old cron trio (`webcam-every15min.sh`, `webcam-everyhour.sh`, `webcam-everyday.py`).

This is **capture/storage only** — the Node website in the repo root is separate.

## Capture window

| What | When |
|------|------|
| Capture | Every **15 minutes** during the configured Europe/Zurich window (default **08:00–17:00**, both endpoints inclusive) |
| Outside window | No capture, no new thumbnails, no new DB rows. `latest.jpg` keeps pointing at the last good daytime image. |
| Retention | Daily **03:00** (any time of day is fine) |

In Home Assistant, open **Webcam Weissenberge**, edit both times, and select **Zeiten speichern**. The Pi reads the schedule at the next quarter hour and keeps the last known schedule if the settings database is temporarily unavailable. The Home Assistant package and dashboard are under `deploy/homeassistant/`. The Pi reads the database schedule when `WEBCAM_SCHEDULE_FROM_DB=1`; otherwise it uses the default window.

## Folder structure

Default data root: `/var/lib/webcam` (`WEBCAM_DATA_DIR`).

```text
/var/lib/webcam/
  latest.jpg          → symlink to newest raw image (atomic swap)
  webcam.jpg          → same target (legacy URL for the website)
  raw/YYYY/MM/DD/HHMMSS.jpg
  thumbs/YYYY/MM/DD/HHMMSS.jpg
  logs/capture.log
  logs/retention.log
```

DB table `webcam1` stores `filename` like `raw/2026/09/19/120000.jpg` plus `timestamp`.

## Retention policy

| Age | Keep |
|-----|------|
| **Current local calendar day** | Every 15‑minute frame |
| **Older days** | **1 image per day** (closest to 12:00), kept permanently |

When a raw file is deleted, the matching thumbnail and `webcam1` row are deleted too.

## Capture settings

- Tool: `fswebcam`
- Resolution: 1280×720
- Frames to average: **8** (was 50)
- JPEG quality: ~85
- Write path: temp file → `rename()` into `raw/…` (Nginx never serves a half-written file)
- Thumbnails: `ffmpeg` → 320×180 under `thumbs/`

## Install (on the Pi)

```bash
# From a checkout of this repo:
cd pi-webcam
sudo ./install.sh
sudo nano /opt/weissenberge-webcam/.env   # set DB_* secrets
sudo systemctl restart webcam-capture.timer
```

Manual packages if not using `install.sh`:

```bash
sudo apt install fswebcam ffmpeg python3-venv
python3 -m venv /opt/weissenberge-webcam/.venv
/opt/weissenberge-webcam/.venv/bin/pip install -r requirements.txt
sudo usermod -aG video scrawl-minimal-storm
```

### systemd timers

| Unit | Schedule |
|------|----------|
| `webcam-capture.timer` | Every quarter hour. The capture service checks the configured window. |
| `webcam-retention.timer` | `03:00` daily |

```bash
systemctl list-timers 'webcam-*'
# Manual test capture — always takes a frame (ignores 08:00–17:00)
sudo -u scrawl-minimal-storm /opt/weissenberge-webcam/.venv/bin/python /opt/weissenberge-webcam/capture.py
```

The timer invokes `capture.py --scheduled` (skips outside the daytime window). A plain manual run never skips for time-of-day.

Services run as **scrawl-minimal-storm** (in group `video`), not via `sudo bash`.

After enabling timers, **remove the old cron jobs** (`webcam-every15min.sh`, `webcam-everyhour.sh`, `webcam-everyday.py`) so they do not double-capture.

### Nginx

Include the snippet and reload:

```nginx
include /etc/nginx/snippets/weissenberge-webcam.conf;
```

Access logging is **off** for webcam image paths to reduce SD wear. Serves `latest.jpg` / `webcam.jpg`, `raw/`, and `thumbs/`.

## Environment variables

See [`.env.example`](../pi-webcam/.env.example). Required:

| Variable | Purpose |
|----------|---------|
| `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` | Postgres (`webcam1`) |
| `WEBCAM_DATA_DIR` | Storage root (default `/var/lib/webcam`) |
| `WEBCAM_DEVICE` | e.g. `/dev/video0` |

Never commit a real `.env`.

## Graceful failure

If `fswebcam` fails (busy camera, USB glitch), the script logs the error and exits non‑zero **without** changing `latest.jpg` / `webcam.jpg`, so the website keeps showing the last successful daytime frame overnight and during outages.
