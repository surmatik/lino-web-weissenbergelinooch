#!/usr/bin/env bash
# Install the Weissenberge Pi webcam pipeline onto Raspberry Pi OS.
# Run as root on lino-home-weissenberge-pi-webcam-01.
set -euo pipefail

APP_USER="${APP_USER:-scrawl-minimal-storm}"
INSTALL_DIR="${INSTALL_DIR:-/opt/weissenberge-webcam}"
DATA_DIR="${DATA_DIR:-/var/lib/webcam}"
REPO_SRC="$(cd "$(dirname "$0")" && pwd)"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root (sudo)." >&2
  exit 1
fi

id -u "$APP_USER" >/dev/null
usermod -aG video "$APP_USER"

if [[ "${SKIP_APT:-0}" != "1" ]]; then
  apt-get update
  apt-get install -y --no-install-recommends \
    python3 python3-venv python3-pip \
    fswebcam ffmpeg \
    nginx
else
  echo "SKIP_APT=1 — not installing packages via apt"
  for cmd in python3 fswebcam ffmpeg; do
    command -v "$cmd" >/dev/null || {
      echo "Missing required command: $cmd" >&2
      exit 1
    }
  done
fi

mkdir -p "$INSTALL_DIR" "$DATA_DIR"/{raw,thumbs,logs}
rsync -a --delete \
  --exclude '.venv' \
  --exclude '.env' \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  "$REPO_SRC/" "$INSTALL_DIR/"

python3 -m venv "$INSTALL_DIR/.venv"
"$INSTALL_DIR/.venv/bin/pip" install --upgrade pip
"$INSTALL_DIR/.venv/bin/pip" install -r "$INSTALL_DIR/requirements.txt"

if [[ ! -f "$INSTALL_DIR/.env" ]]; then
  cp "$INSTALL_DIR/.env.example" "$INSTALL_DIR/.env"
  echo "Created $INSTALL_DIR/.env — edit DB credentials before enabling timers."
fi

# Ensure WEBCAM_DATA_DIR matches this install
if ! grep -q '^WEBCAM_DATA_DIR=' "$INSTALL_DIR/.env"; then
  echo "WEBCAM_DATA_DIR=$DATA_DIR" >> "$INSTALL_DIR/.env"
fi

chown -R "$APP_USER:$APP_USER" "$INSTALL_DIR" "$DATA_DIR"
chmod 750 "$INSTALL_DIR"
chmod 640 "$INSTALL_DIR/.env"

install -m 644 "$INSTALL_DIR/systemd/"*.service /etc/systemd/system/
install -m 644 "$INSTALL_DIR/systemd/"*.timer /etc/systemd/system/
install -m 644 "$INSTALL_DIR/nginx/weissenberge-webcam.conf" \
  /etc/nginx/snippets/weissenberge-webcam.conf

systemctl daemon-reload
systemctl enable --now webcam-capture.timer
systemctl enable --now webcam-retention.timer

echo
echo "Installed."
echo "  App:   $INSTALL_DIR"
echo "  Data:  $DATA_DIR"
echo "  User:  $APP_USER (video group)"
echo "  Nginx: include snippets/weissenberge-webcam.conf;  then nginx -t && systemctl reload nginx"
echo "  Test:  sudo -u $APP_USER $INSTALL_DIR/.venv/bin/python $INSTALL_DIR/capture.py"
