"""Fetch missing subtitle languages from the OpenSubtitles REST API (optional: needs a key)."""
from __future__ import annotations

import json
import logging
import re
from typing import TYPE_CHECKING

from .. import config
from ..fetch import FetchError, fetch_bytes
from .vtt import decode_text, srt_to_vtt

if TYPE_CHECKING:
    from ..torrent.manager import Job

log = logging.getLogger("worker.subs")
API = "https://api.opensubtitles.com/api/v1"
_LANG = re.compile(r"^[a-z]{2}$")
_IMDB = re.compile(r"^tt\d{5,10}$")


async def _api_json(path: str, *, method: str = "GET", body: dict[str, object] | None = None) -> dict[str, object]:
    import aiohttp

    headers = {"Api-Key": config.OPENSUBTITLES_API_KEY, "User-Agent": "Hypertube v1.0",
               "Accept": "application/json", "Content-Type": "application/json"}
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as s:
        async with s.request(method, API + path, headers=headers, data=json.dumps(body) if body else None) as r:
            if r.status != 200:
                raise FetchError(f"http_{r.status}")
            return await r.json()


async def fetch_missing(job: "Job", imdb_id: str, languages: list[str]) -> None:
    if not config.OPENSUBTITLES_API_KEY or not _IMDB.match(imdb_id):
        return
    from ..torrent.manager import save_subtitle

    for lang in languages:
        if not _LANG.match(lang) or lang in job.subtitles:
            continue
        try:
            res = await _api_json(f"/subtitles?imdb_id={int(imdb_id[2:])}&languages={lang}&order_by=download_count")
            data = res.get("data") or []
            if not isinstance(data, list) or not data:
                continue
            files = data[0].get("attributes", {}).get("files", [])
            if not files:
                continue
            dl = await _api_json("/download", method="POST", body={"file_id": files[0]["file_id"]})
            link = str(dl.get("link", ""))
            raw = await fetch_bytes(link, 5 * 1024 * 1024)
            await save_subtitle(job, lang, "opensubtitles", srt_to_vtt(decode_text(raw)))
        except (FetchError, KeyError, ValueError, OSError) as e:
            log.info("no %s subtitles from OpenSubtitles for %s: %s", lang, job.movie_id, e)
        except Exception as e:  # noqa: BLE001 - network flakiness must not kill the worker
            log.info("OpenSubtitles lookup failed for %s: %s", job.movie_id, e)
