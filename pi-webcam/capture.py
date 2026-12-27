"""Capture a webcam frame into dated raw/ + thumbs/, update latest.jpg, insert DB row."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, time
from pathlib import Path

import psycopg2

from common import (
    CAPTURE_END,
    CAPTURE_START,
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


def capture_fswebcam(dest: Path, backlight: int = 80) -> None:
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
        "8",
        "--delay",
        "2",
        "--set",
        f"Backlight Compensation={backlight}",
        str(dest),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        err = (result.stderr or result.stdout or "").strip() or f"exit {result.returncode}"
        raise RuntimeError(f"fswebcam failed: {err}")
    if not dest.is_file() or dest.stat().st_size < 1000:
        raise RuntimeError("fswebcam produced an empty or missing file")


def measure_foreground_luminance(photo: Path) -> tuple[float, float]:
    result = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "info", "-i", str(photo),
            "-vf", "crop=iw:ih*0.4:0:ih*0.6,signalstats,metadata=print",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=True,
    )
    values = {}
    for line in result.stderr.splitlines():
        if "lavfi.signalstats." in line:
            name, _, value = line.split("lavfi.signalstats.", 1)[1].partition("=")
            values[name] = value
    return float(values["YAVG"]), float(values["YHIGH"])


def capture_balanced(dest: Path) -> None:
    capture_fswebcam(dest)
    try:
        average, highlights = measure_foreground_luminance(dest)
        # Measure the snowy foreground separately from the shaded mountains and sky.
        if average < 210 or highlights < 235:
            return

        retry = dest.with_name("reduced-backlight.jpg")
        for level in (65, 0):
            capture_fswebcam(retry, backlight=level)
            candidate_average, candidate_highlights = measure_foreground_luminance(retry)
            if 120 <= candidate_average <= average - 5 and candidate_highlights <= highlights - 6:
                retry.replace(dest)
                logger.info(
                    "Reduced backlight to %s for bright foreground (luminance %.0f → %.0f)",
                    level, average, candidate_average,
                )
                return
    except (KeyError, OSError, RuntimeError, ValueError, subprocess.SubprocessError) as exc:
        logger.warning("Exposure check failed; keeping the original capture: %s", exc)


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
        "-f",
        "image2",
        "-update",
        "1",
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


def read_capture_window() -> tuple[time, time]:
    if os.getenv("WEBCAM_SCHEDULE_FROM_DB") != "1":
        return CAPTURE_START, CAPTURE_END

    cache = DATA_DIR / ".capture-window.json"
    try:
        cfg = db_config()
        with psycopg2.connect(
            host=cfg.host, port=cfg.port, dbname=cfg.name,
            user=cfg.user, password=cfg.password, connect_timeout=4,
            options="-c statement_timeout=4000",
        ) as conn, conn.cursor() as cur:
            cur.execute("SELECT start_time, end_time FROM public.webcam_schedule WHERE id = 1")
            start, end = cur.fetchone()
        try:
            tmp = cache.with_suffix(".tmp")
            tmp.write_text(json.dumps([start.isoformat(), end.isoformat()]))
            atomic_replace(tmp, cache)
        except OSError as exc:
            logger.warning("Could not save the local capture window: %s", exc)
        return start, end
    except (psycopg2.Error, RuntimeError, TypeError) as exc:
        logger.warning("Could not load capture times; using the last local settings: %s", exc)
        try:
            start, end = json.loads(cache.read_text())
            return time.fromisoformat(start), time.fromisoformat(end)
        except (OSError, ValueError, TypeError):
            return CAPTURE_START, CAPTURE_END


def run(*, respect_window: bool = False) -> int:
    ensure_layout()
    moment = now_local()

    if respect_window:
        start, end = read_capture_window()
        if not in_capture_window(moment, start, end):
            logger.info(
                "Outside capture window (%s–%s %s); skipping local time %s",
                start.strftime("%H:%M"), end.strftime("%H:%M"), moment.tzname(),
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
            capture_balanced(tmp_raw)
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
        help="Respect the configured window (used by the systemd timer)",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    sys.exit(run(respect_window=args.scheduled))
