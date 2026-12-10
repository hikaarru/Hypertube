"""Small async data layer. Every value goes through a query parameter."""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from . import config

_pool: AsyncConnectionPool | None = None

_DOWNLOAD_COLS = {
    "swarm", "infohash", "status", "file_name", "file_size", "progress",
    "mode", "duration", "probe", "error", "completed_at",
}


async def open_pool() -> None:
    global _pool
    _pool = AsyncConnectionPool(config.DATABASE_URL, min_size=1, max_size=6, open=False,
                                kwargs={"row_factory": dict_row, "autocommit": True})
    await _pool.open(wait=True, timeout=30)


async def close_pool() -> None:
    if _pool is not None:
        await _pool.close()


def pool() -> AsyncConnectionPool:
    if _pool is None:
        raise RuntimeError("pool not open")
    return _pool


async def get_download(movie_id: str) -> dict[str, Any] | None:
    async with pool().connection() as conn:
        cur = await conn.execute("SELECT * FROM downloads WHERE movie_id = %s", (movie_id,))
        return await cur.fetchone()


async def upsert_download(movie_id: str, **fields: Any) -> None:
    cols = [c for c in fields if c in _DOWNLOAD_COLS]
    if len(cols) != len(fields):
        raise ValueError("unknown column")
    values = [json.dumps(fields[c]) if c == "probe" and fields[c] is not None else fields[c] for c in cols]
    # Column names come from the fixed whitelist above, never from input.
    col_sql = ", ".join(cols)
    ph = ", ".join(["%s"] * len(cols))
    upd = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols)
    sql = (f"INSERT INTO downloads (movie_id, {col_sql}) VALUES (%s, {ph}) "
           f"ON CONFLICT (movie_id) DO UPDATE SET {upd}, updated_at = now()")
    async with pool().connection() as conn:
        await conn.execute(sql, (movie_id, *values))


async def add_subtitle(movie_id: str, lang: str, source: str, path: str) -> None:
    async with pool().connection() as conn:
        await conn.execute(
            "INSERT INTO subtitles (movie_id, lang, source, path) VALUES (%s, %s, %s, %s) "
            "ON CONFLICT (movie_id, lang) DO NOTHING",
            (movie_id, lang, source, path),
        )


async def list_subtitles(movie_id: str) -> list[str]:
    async with pool().connection() as conn:
        cur = await conn.execute("SELECT lang FROM subtitles WHERE movie_id = %s ORDER BY lang", (movie_id,))
        return [r["lang"] for r in await cur.fetchall()]


async def stale_downloads(cutoff: datetime) -> list[str]:
    """Downloads nobody watched since `cutoff` (falls back to completion / creation time)."""
    async with pool().connection() as conn:
        cur = await conn.execute(
            "SELECT movie_id::text AS id FROM downloads "
            "WHERE COALESCE(last_watched_at, completed_at, created_at) < %s",
            (cutoff,),
        )
        return [r["id"] for r in await cur.fetchall()]


async def eviction_candidates() -> list[str]:
    async with pool().connection() as conn:
        cur = await conn.execute(
            "SELECT movie_id::text AS id FROM downloads WHERE status = 'complete' "
            "ORDER BY COALESCE(last_watched_at, completed_at) ASC"
        )
        return [r["id"] for r in await cur.fetchall()]


async def delete_download(movie_id: str) -> None:
    async with pool().connection() as conn:
        await conn.execute("DELETE FROM subtitles WHERE movie_id = %s", (movie_id,))
        await conn.execute("DELETE FROM downloads WHERE movie_id = %s", (movie_id,))
