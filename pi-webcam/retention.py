"""Thin and delete old webcam images according to the retention policy."""

from __future__ import annotations

import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import psycopg2

from common import (
    DATA_DIR,
    LATEST_NAME,
    RAW_DIR,
    db_config,
    ensure_layout,
    iter_raw_images,
    now_local,
    setup_logging,
    thumb_path_for,
)

logger = setup_logging("retention")


def delete_db_rows(filenames: list[str]) -> int:
    if not filenames:
        return 0
    cfg = db_config()
    conn = psycopg2.connect(
        host=cfg.host,
        port=cfg.port,
        dbname=cfg.name,
        user=cfg.user,
        password=cfg.password,
        connect_timeout=10,
    )
    deleted = 0
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM webcam1 WHERE filename = ANY(%s)",
                    (filenames,),
                )
                deleted = cur.rowcount
    finally:
        conn.close()
    return deleted


def remove_files(rel_names: list[str]) -> tuple[int, int]:
    raw_n = 0
    thumb_n = 0
    for rel in rel_names:
        raw = RAW_DIR / rel
        thumb = thumb_path_for(rel)
        try:
            if raw.is_file():
                raw.unlink()
                raw_n += 1
        except OSError as exc:
            logger.warning("Could not delete raw %s: %s", rel, exc)
        try:
            if thumb.is_file():
                thumb.unlink()
                thumb_n += 1
        except OSError as exc:
            logger.warning("Could not delete thumb %s: %s", rel, exc)
        # Clean empty day/month dirs best-effort
        for parent in (raw.parent, thumb.parent):
            try:
                if parent.exists() and not any(parent.iterdir()):
                    parent.rmdir()
            except OSError:
                pass
    return raw_n, thumb_n


def choose_keepers(items: list[tuple[str, Path, datetime]], now: datetime) -> set[str]:
    """
    Policy:
    - Current local calendar day: keep all (15‑minute frames)
    - Older days: keep 1 image per calendar day (prefer nearest to 12:00)
    """
    today = (now.year, now.month, now.day)
    keep: set[str] = set()
    daily_buckets: dict[tuple[int, int, int], list[tuple[str, datetime]]] = defaultdict(list)

    for rel, _path, stamp in items:
        day_key = (stamp.year, stamp.month, stamp.day)
        if day_key == today:
            keep.add(rel)
            continue
        daily_buckets[day_key].append((rel, stamp))

    for _key, group in daily_buckets.items():
        # Prefer the capture closest to local noon.
        noon_target = datetime(
            group[0][1].year,
            group[0][1].month,
            group[0][1].day,
            12,
            0,
            0,
            tzinfo=group[0][1].tzinfo,
        )
        best = min(group, key=lambda row: abs((row[1] - noon_target).total_seconds()))
        keep.add(best[0])

    return keep


def run() -> int:
    ensure_layout()
    now = now_local()
    items = iter_raw_images()
    if not items:
        logger.info("No raw images found — nothing to do")
        return 0

    keep = choose_keepers(items, now)
    # Keep the last live image available overnight and during capture outages.
    latest = DATA_DIR / LATEST_NAME
    if latest.is_symlink():
        target = latest.resolve()
        if target.is_relative_to(RAW_DIR.resolve()):
            keep.add(target.relative_to(RAW_DIR.resolve()).as_posix())
    delete_rels = [rel for rel, _path, _stamp in items if rel not in keep]
    delete_db_names = [f"raw/{rel}" for rel in delete_rels]

    logger.info(
        "Retention scan: %s images, keep %s, delete %s",
        len(items),
        len(keep),
        len(delete_rels),
    )
    if not delete_rels:
        logger.info("Nothing to delete")
        return 0

    try:
        db_deleted = delete_db_rows(delete_db_names)
    except Exception as exc:
        logger.error("DB delete failed (files not removed): %s", exc)
        return 1

    raw_n, thumb_n = remove_files(delete_rels)
    logger.info(
        "Deleted raw=%s thumbs=%s db_rows=%s",
        raw_n,
        thumb_n,
        db_deleted,
    )
    for rel in delete_rels[:20]:
        logger.info("  removed %s", rel)
    if len(delete_rels) > 20:
        logger.info("  … and %s more", len(delete_rels) - 20)
    return 0


if __name__ == "__main__":
    sys.exit(run())
