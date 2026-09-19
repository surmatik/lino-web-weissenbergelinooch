"""Shared configuration and helpers for the Weissenberge Pi webcam pipeline."""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover
    def load_dotenv(*_args, **_kwargs):
        return False

SCRIPT_DIR = Path(__file__).resolve().parent
load_dotenv(SCRIPT_DIR / ".env")

TZ_NAME = os.getenv("WEBCAM_TZ", "Europe/Zurich")
TZ = ZoneInfo(TZ_NAME)

CAPTURE_START = time(8, 0)
CAPTURE_END = time(17, 0)  # inclusive: 17:00 is the last slot

DATA_DIR = Path(os.getenv("WEBCAM_DATA_DIR", "/var/lib/webcam")).expanduser()
RAW_DIR = DATA_DIR / "raw"
THUMBS_DIR = DATA_DIR / "thumbs"
TIMELAPSES_DIR = DATA_DIR / "timelapses"
LOG_DIR = DATA_DIR / "logs"
LATEST_NAME = "latest.jpg"
WEBCAM_COMPAT_NAME = "webcam.jpg"  # alias for existing website clients

DEVICE = os.getenv("WEBCAM_DEVICE", "/dev/video0")
WIDTH = int(os.getenv("WEBCAM_WIDTH", "1280"))
HEIGHT = int(os.getenv("WEBCAM_HEIGHT", "720"))
FRAMES = int(os.getenv("WEBCAM_FRAMES", "8"))
JPEG_QUALITY = int(os.getenv("WEBCAM_JPEG_QUALITY", "85"))
THUMB_WIDTH = int(os.getenv("WEBCAM_THUMB_WIDTH", "320"))
THUMB_HEIGHT = int(os.getenv("WEBCAM_THUMB_HEIGHT", "180"))

FILENAME_RE = re.compile(
    r"^(?P<year>\d{4})/(?P<month>\d{2})/(?P<day>\d{2})/(?P<hms>\d{6})\.jpg$"
)


@dataclass(frozen=True)
class DbConfig:
    host: str
    port: int
    name: str
    user: str
    password: str


def db_config() -> DbConfig:
    password = os.getenv("DB_PASSWORD", "")
    if not password:
        raise RuntimeError("DB_PASSWORD is missing — set it in pi-webcam/.env")
    return DbConfig(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        name=os.getenv("DB_NAME", "weissenberge"),
        user=os.getenv("DB_USER", "webcam"),
        password=password,
    )


def now_local() -> datetime:
    return datetime.now(TZ)


def in_capture_window(moment: datetime | None = None) -> bool:
    """True if local time is between 08:00 and 17:00 inclusive (last slot 17:00)."""
    moment = moment or now_local()
    local = moment.astimezone(TZ)
    minutes = local.hour * 60 + local.minute
    start = CAPTURE_START.hour * 60 + CAPTURE_START.minute
    end = CAPTURE_END.hour * 60 + CAPTURE_END.minute
    return start <= minutes <= end


def ensure_layout() -> None:
    for path in (RAW_DIR, THUMBS_DIR, TIMELAPSES_DIR, LOG_DIR):
        path.mkdir(parents=True, exist_ok=True)


def setup_logging(name: str) -> logging.Logger:
    ensure_layout()
    logger = logging.getLogger(name)
    if logger.handlers:
        return logger
    logger.setLevel(logging.INFO)
    formatter = logging.Formatter(
        "%(asctime)s %(levelname)s [%(name)s] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    file_handler = logging.FileHandler(LOG_DIR / f"{name}.log", encoding="utf-8")
    file_handler.setFormatter(formatter)
    stream_handler = logging.StreamHandler()
    stream_handler.setFormatter(formatter)
    logger.addHandler(file_handler)
    logger.addHandler(stream_handler)
    return logger


def stamp_parts(moment: datetime) -> tuple[str, str, str, str]:
    local = moment.astimezone(TZ)
    return (
        f"{local.year:04d}",
        f"{local.month:02d}",
        f"{local.day:02d}",
        f"{local.hour:02d}{local.minute:02d}{local.second:02d}",
    )


def relative_raw_name(moment: datetime) -> str:
    year, month, day, hms = stamp_parts(moment)
    return f"{year}/{month}/{day}/{hms}.jpg"


def raw_path_for(rel_name: str) -> Path:
    return RAW_DIR / rel_name


def thumb_path_for(rel_name: str) -> Path:
    return THUMBS_DIR / rel_name


def parse_rel_name(rel_name: str) -> datetime | None:
    match = FILENAME_RE.match(rel_name.replace("\\", "/"))
    if not match:
        return None
    hms = match.group("hms")
    try:
        return datetime(
            int(match.group("year")),
            int(match.group("month")),
            int(match.group("day")),
            int(hms[0:2]),
            int(hms[2:4]),
            int(hms[4:6]),
            tzinfo=TZ,
        )
    except ValueError:
        return None


def atomic_replace(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    os.replace(src, dest)


def atomic_symlink(target: Path, link_path: Path) -> None:
    """Atomically point link_path at target (absolute)."""
    link_path.parent.mkdir(parents=True, exist_ok=True)
    abs_target = target.resolve()
    tmp = link_path.with_name(f".{link_path.name}.new")
    if tmp.exists() or tmp.is_symlink():
        tmp.unlink()
    tmp.symlink_to(abs_target)
    os.replace(tmp, link_path)


def iter_raw_images() -> list[tuple[str, Path, datetime]]:
    """Return (relative_name, path, local_dt) sorted oldest→newest."""
    items: list[tuple[str, Path, datetime]] = []
    if not RAW_DIR.exists():
        return items
    for path in RAW_DIR.rglob("*.jpg"):
        try:
            rel = str(path.relative_to(RAW_DIR)).replace("\\", "/")
        except ValueError:
            continue
        stamp = parse_rel_name(rel)
        if stamp is None:
            continue
        items.append((rel, path, stamp))
    items.sort(key=lambda row: row[2])
    return items


def hours_ago(moment: datetime, hours: float) -> datetime:
    return moment - timedelta(hours=hours)


def days_ago(moment: datetime, days: float) -> datetime:
    return moment - timedelta(days=days)
