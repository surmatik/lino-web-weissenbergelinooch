"""Build a daily timelapse MP4 from that day's 08:00–17:00 captures."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

from common import (
    CAPTURE_END,
    CAPTURE_START,
    RAW_DIR,
    TIMELAPSES_DIR,
    TZ,
    ensure_layout,
    iter_raw_images,
    now_local,
    setup_logging,
)

logger = setup_logging("timelapse")

# Frames per second in the finished clip (a full day ≈ 37 frames @ 15 min).
FPS = 6


def day_images(day: datetime) -> list[Path]:
    start = datetime(day.year, day.month, day.day, CAPTURE_START.hour, CAPTURE_START.minute, tzinfo=TZ)
    end = datetime(day.year, day.month, day.day, CAPTURE_END.hour, CAPTURE_END.minute, tzinfo=TZ)
    paths: list[Path] = []
    for _rel, path, stamp in iter_raw_images():
        if start <= stamp <= end:
            paths.append(path)
    return paths


def build_timelapse(day: datetime, force: bool = False) -> int:
    ensure_layout()
    out = TIMELAPSES_DIR / f"{day.year:04d}" / f"{day.month:02d}" / f"{day.day:02d}.mp4"
    if out.exists() and not force:
        logger.info("Timelapse already exists: %s", out)
        return 0

    frames = day_images(day)
    if len(frames) < 2:
        logger.warning(
            "Not enough frames for %s (%s) — skipping",
            day.date(),
            len(frames),
        )
        return 0

    if not shutil.which("ffmpeg"):
        logger.error("ffmpeg is not installed")
        return 1

    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="webcam-tl-", dir=str(TIMELAPSES_DIR)) as tmpdir:
        list_file = Path(tmpdir) / "frames.txt"
        with list_file.open("w", encoding="utf-8") as handle:
            for frame in frames:
                # ffmpeg concat demuxer needs escaped paths
                escaped = str(frame.resolve()).replace("'", r"'\''")
                handle.write(f"file '{escaped}'\n")
                handle.write(f"duration {1 / FPS:.4f}\n")
            # Repeat last frame for concat demuxer quirks
            last = str(frames[-1].resolve()).replace("'", r"'\''")
            handle.write(f"file '{last}'\n")

        tmp_out = Path(tmpdir) / "out.mp4"
        cmd = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-vf",
            "format=yuv420p",
            "-movflags",
            "+faststart",
            str(tmp_out),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        if result.returncode != 0:
            err = (result.stderr or "").strip() or f"exit {result.returncode}"
            logger.error("ffmpeg timelapse failed: %s", err)
            return 1

        staging = out.with_suffix(".mp4.part")
        if staging.exists():
            staging.unlink()
        shutil.copy2(tmp_out, staging)
        staging.replace(out)
        logger.info(
            "Timelapse OK: %s (%s frames, %s bytes)",
            out,
            len(frames),
            out.stat().st_size,
        )
    return 0


def run() -> int:
    """Default: build yesterday if morning, else today (after window close)."""
    now = now_local()
    if now.hour < CAPTURE_END.hour or (
        now.hour == CAPTURE_END.hour and now.minute < CAPTURE_END.minute + 5
    ):
        # Before ~17:05 → finish yesterday (idempotent if already done).
        target = (now - timedelta(days=1)).replace(
            hour=12, minute=0, second=0, microsecond=0
        )
    else:
        target = now.replace(hour=12, minute=0, second=0, microsecond=0)
    return build_timelapse(target)


if __name__ == "__main__":
    force = "--force" in sys.argv
    if len(sys.argv) >= 2 and sys.argv[1] not in ("--force",):
        # Optional YYYY-MM-DD argument
        day = datetime.strptime(sys.argv[1], "%Y-%m-%d").replace(tzinfo=TZ)
        sys.exit(build_timelapse(day, force=force))
    sys.exit(run())
