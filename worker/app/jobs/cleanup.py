"""Delete movies nobody watched for RETENTION_DAYS, and keep disk use under the cap."""
from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import TYPE_CHECKING

from .. import config, db

if TYPE_CHECKING:
    from ..torrent.manager import Manager

log = logging.getLogger("worker.cleanup")


def cutoff(now: datetime, days: float = config.RETENTION_DAYS) -> datetime:
    return now - timedelta(days=days)


def dir_size(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.lstat(os.path.join(root, f)).st_size
            except OSError:
                pass
    return total


async def cleanup_once(manager: "Manager", now: datetime | None = None) -> list[str]:
    now = now or datetime.now(timezone.utc)
    removed: list[str] = []
    for movie_id in await db.stale_downloads(cutoff(now)):
        job = manager.jobs.get(movie_id)
        if job is not None and job.status not in ("ready", "error") and not job.complete:
            continue  # being downloaded right now
        await manager.forget(movie_id)
        removed.append(movie_id)
        log.info("removed %s: not watched for %s days", movie_id, config.RETENTION_DAYS)

    used = await asyncio.to_thread(dir_size, config.DATA_DIR)
    if used > config.MEDIA_MAX_BYTES:
        for movie_id in await db.eviction_candidates():
            if used <= config.MEDIA_MAX_BYTES:
                break
            if movie_id in manager.jobs and manager.jobs[movie_id].status != "error":
                continue
            size = await asyncio.to_thread(dir_size, config.DATA_DIR / movie_id)
            await manager.forget(movie_id)
            used -= size
            removed.append(movie_id)
            log.info("evicted %s to stay under the disk cap", movie_id)
    return removed


async def cleanup_loop(manager: "Manager", interval_s: float = 3600) -> None:
    while True:
        try:
            await cleanup_once(manager)
        except Exception as e:  # noqa: BLE001
            log.error("cleanup failed: %s", e)
        await asyncio.sleep(interval_s)
