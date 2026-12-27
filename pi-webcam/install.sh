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

apt_try_install() {
  # Install one package at a time so a broken mirror for nginx/python
  # does not block ffmpeg / capture dependencies.
  local pkg="$1"
  if dpkg -s "$pkg" >/dev/null 2>&1; then
    echo "Already installed: $pkg"
    return 0
  fi
  if apt-get install -y --no-install-recommends "$pkg"; then
    return 0
  fi
  echo "WARNING: could not install $pkg (apt error) — continuing" >&2
  return 0
}

if [[ "${SKIP_APT:-0}" != "1" ]]; then
  apt-get update
  # Core capture deps first (usually from raspberrypi.org / main, not security).
  apt_try_install rsync
  apt_try_install fswebcam
  apt_try_install ffmpeg
  apt_try_install python3
  apt_try_install python3-pip
  apt_try_install python3-venv
  # Host nginx is optional (snippet only installed if present).
  if [[ "${SKIP_NGINX_APT:-0}" != "1" ]]; then
    apt_try_install nginx
  fi
else
  echo "SKIP_APT=1 — not installing packages via apt"
fi

for cmd in python3 fswebcam ffmpeg rsync; do
  command -v "$cmd" >/dev/null || {
    echo "Missing required command: $cmd" >&2
    exit 1
  }
done

mkdir -p "$INSTALL_DIR" "$DATA_DIR"/{raw,thumbs,logs}
rsync -a \
  --exclude 'legacy' \
  --exclude '.venv' \
  --exclude '.env' \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  "$REPO_SRC/" "$INSTALL_DIR/"

if ! python3 -m venv "$INSTALL_DIR/.venv"; then
  echo "python3 -m venv failed — trying virtualenv via pip" >&2
  python3 -m pip install --user virtualenv
  python3 -m virtualenv "$INSTALL_DIR/.venv"
fi
"$INSTALL_DIR/.venv/bin/pip" install --upgrade pip
"$INSTALL_DIR/.venv/bin/pip" install -r "$INSTALL_DIR/requirements.txt"

new_config=0
if [[ ! -f "$INSTALL_DIR/.env" ]]; then
  new_config=1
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

if [[ -d /etc/nginx/snippets ]]; then
  install -m 644 "$INSTALL_DIR/nginx/weissenberge-webcam.conf" \
    /etc/nginx/snippets/weissenberge-webcam.conf
  echo "Nginx snippet installed under /etc/nginx/snippets/"
else
  echo "No /etc/nginx/snippets — skipped host nginx snippet (ok if nginx is in Docker)."
fi

systemctl daemon-reload
if [[ "$new_config" == 1 ]] || grep -Eq '^DB_PASSWORD=(change-me)?$' "$INSTALL_DIR/.env"; then
  echo "Configure .env first, then run systemctl enable --now webcam-capture.timer webcam-retention.timer"
else
  systemctl enable --now webcam-capture.timer webcam-retention.timer
fi

echo
echo "Installed."
echo "  App:   $INSTALL_DIR"
echo "  Data:  $DATA_DIR"
echo "  User:  $APP_USER (video group)"
echo "  Nginx: include snippets/weissenberge-webcam.conf;  then nginx -t && systemctl reload nginx"
echo "  Test:  sudo -u $APP_USER $INSTALL_DIR/.venv/bin/python $INSTALL_DIR/capture.py"
