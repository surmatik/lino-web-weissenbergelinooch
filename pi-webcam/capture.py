"""Capture a webcam frame into dated raw/ + thumbs/, update latest.jpg, insert DB row."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

import psycopg2

from common import (
    DATA_DIR,
    DEVICE,
    FRAMES,
    HEIGHT,
    JPEG_QUALITY,
    LATEST_NAME,
    RAW_DIR,
    THUMB_HEIGHT,
    THUMB_WIDTH,
    WEBCAM_COMPAT_NAME,
    WIDTH,
    atomic_replace,
    atomic_symlink,
    db_config,
    ensure_layout,
    in_capture_window,
    now_local,
    relative_raw_name,
    setup_logging,
    thumb_path_for,
)

logger = setup_logging("capture")


def capture_fswebcam(dest: Path) -> None:
    if not shutil.which("fswebcam"):
        raise RuntimeError("fswebcam is not installed")
    if not Path(DEVICE).exists():
        raise RuntimeError(f"Camera device not found: {DEVICE}")

    cmd = [
        "fswebcam",
        "--device",
        DEVICE,
        "--resolution",
        f"{WIDTH}x{HEIGHT}",
        "--jpeg",
        str(JPEG_QUALITY),
        "-F",
        str(FRAMES),
        "--no-banner",
        "--skip",
        "2",
        str(dest),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        err = (result.stderr or result.stdout or "").strip() or f"exit {result.returncode}"
        raise RuntimeError(f"fswebcam failed: {err}")
    if not dest.is_file() or dest.stat().st_size < 1000:
        raise RuntimeError("fswebcam produced an empty or missing file")


def make_thumbnail(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg is not installed (needed for thumbnails)")
    tmp = dest.with_suffix(".jpg.tmp")
    if tmp.exists():
        tmp.unlink()
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(src),
        "-vf",
        f"scale={THUMB_WIDTH}:{THUMB_HEIGHT}:force_original_aspect_ratio=decrease,"
        f"pad={THUMB_WIDTH}:{THUMB_HEIGHT}:(ow-iw)/2:(oh-ih)/2",
        "-q:v",
        "4",
        str(tmp),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        err = (result.stderr or "").strip() or f"exit {result.returncode}"
        raise RuntimeError(f"thumbnail ffmpeg failed: {err}")
    atomic_replace(tmp, dest)


def insert_db(filename: str, stamp: datetime) -> None:
    cfg = db_config()
    conn = psycopg2.connect(
        host=cfg.host,
        port=cfg.port,
        dbname=cfg.name,
        user=cfg.user,
        password=cfg.password,
        connect_timeout=10,
    )
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO webcam1 (filename, timestamp) VALUES (%s, %s)",
                    (filename, stamp),
                )
    finally:
        conn.close()


def run(*, respect_window: bool = False) -> int:
    ensure_layout()
    moment = now_local()

    # Manual runs always capture; only the systemd timer passes --scheduled.
    if respect_window and not in_capture_window(moment):
        logger.info(
            "Outside capture window (08:00–17:00 %s) — skipping (local=%s)",
            moment.tzname(),
            moment.strftime("%H:%M"),
        )
        return 0

    rel_name = relative_raw_name(moment)
    final_raw = RAW_DIR / rel_name
    final_thumb = thumb_path_for(rel_name)
    latest = DATA_DIR / LATEST_NAME
    compat = DATA_DIR / WEBCAM_COMPAT_NAME

    with tempfile.TemporaryDirectory(prefix="webcam-cap-", dir=str(DATA_DIR)) as tmpdir:
        tmp_raw = Path(tmpdir) / "capture.jpg"
        try:
            logger.info("Capturing %s via %s …", rel_name, DEVICE)
            capture_fswebcam(tmp_raw)
            final_raw.parent.mkdir(parents=True, exist_ok=True)
            staging = final_raw.with_suffix(".jpg.part")
            if staging.exists():
                staging.unlink()
            shutil.copy2(tmp_raw, staging)
            atomic_replace(staging, final_raw)
            make_thumbnail(final_raw, final_thumb)
            atomic_symlink(final_raw, latest)
            # Keep legacy URL /webcam/webcam.jpg working for the website.
            atomic_symlink(final_raw, compat)
            db_filename = f"raw/{rel_name}"
            insert_db(db_filename, moment)
            logger.info("Capture OK: %s (%s bytes)", db_filename, final_raw.stat().st_size)
            return 0
        except Exception as exc:
            logger.error("Capture failed: %s", exc)
            # Leave latest.jpg pointing at the previous successful image.
            return 1


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Capture one webcam frame")
    parser.add_argument(
        "--scheduled",
        action="store_true",
        help="Respect 08:00–17:00 window (used by the systemd timer)",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    sys.exit(run(respect_window=args.scheduled))
