"""Worker HTTP API (internal network only; every route but /health needs the shared key)."""
from __future__ import annotations

import asyncio
import hmac
import ipaddress
import logging
import re
from typing import Any

from aiohttp import web

from . import config, db
from .jobs.cleanup import cleanup_loop
from .stream.server import native_type, serve_range, serve_transcode
from .stream.transcode import HEIGHTS
from .subs.vtt import shift_vtt
from .torrent.manager import Manager

log = logging.getLogger("worker")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
LANG = re.compile(r"^[a-z]{2}$")
MANAGER = web.AppKey("manager", Manager)
CLEANUP = web.AppKey("cleanup", asyncio.Task)


def _json_error(status: int, code: str) -> web.Response:
    return web.json_response({"error": code}, status=status)


@web.middleware
async def guard(request: web.Request, handler: Any) -> web.StreamResponse:
    path = request.path
    if path == "/health":
        return await handler(request)
    if path.startswith("/internal/raw/"):
        remote = request.remote or ""
        try:
            loopback = ipaddress.ip_address(remote).is_loopback
        except ValueError:
            loopback = False
        token = request.query.get("k", "")
        if not loopback or not hmac.compare_digest(token, config.INTERNAL_TOKEN):
            return _json_error(403, "forbidden")
        return await handler(request)
    key = request.headers.get("X-Worker-Key", "")
    if not config.WORKER_KEY or not hmac.compare_digest(key, config.WORKER_KEY):
        return _json_error(401, "unauthorized")
    return await handler(request)


def _movie_id(request: web.Request) -> str:
    mid = request.match_info["movie_id"].lower()
    if not UUID.match(mid):
        raise web.HTTPNotFound(text='{"error":"not_found"}', content_type="application/json")
    return mid


def _valid_sources(body: Any) -> list[dict[str, Any]]:
    if not isinstance(body, dict) or not isinstance(body.get("sources"), list):
        raise web.HTTPUnprocessableEntity(text='{"error":"invalid_body"}', content_type="application/json")
    out = []
    for s in body["sources"][:3]:
        if (isinstance(s, dict) and s.get("kind") in ("pdt", "archive")
                and isinstance(s.get("torrentUrl"), str) and len(s["torrentUrl"]) < 2048):
            pf = s.get("preferFile")
            out.append({"kind": s["kind"], "torrentUrl": s["torrentUrl"],
                        "preferFile": pf if isinstance(pf, str) and len(pf) < 512 else None})
    if not out:
        raise web.HTTPUnprocessableEntity(text='{"error":"no_sources"}', content_type="application/json")
    return out


async def health(_: web.Request) -> web.Response:
    return web.json_response({"ok": True})


async def ensure(request: web.Request) -> web.Response:
    mid = _movie_id(request)
    try:
        body = await request.json()
    except ValueError:
        return _json_error(422, "invalid_json")
    sources = _valid_sources(body)
    langs = [lng for lng in body.get("languages", []) if isinstance(lng, str) and LANG.match(lng)][:3]
    imdb = body.get("imdbId") if isinstance(body.get("imdbId"), str) else None
    snap = await request.app[MANAGER].ensure(mid, {"sources": sources, "languages": langs, "imdbId": imdb})
    return web.json_response(snap)


async def status(request: web.Request) -> web.Response:
    snap = request.app[MANAGER].status(_movie_id(request))
    if snap is None:
        return web.json_response({"status": "idle"})
    return web.json_response(snap)


async def delete(request: web.Request) -> web.Response:
    await request.app[MANAGER].forget(_movie_id(request))
    return web.Response(status=204)


async def stream(request: web.Request) -> web.StreamResponse:
    m = request.app[MANAGER]
    job = m.jobs.get(_movie_id(request))
    if job is None or job.status != "ready" or job.media is None:
        return _json_error(409, "not_ready")
    h = request.query.get("h", "")
    height = int(h) if h.isdigit() and int(h) in HEIGHTS else None  # whitelist: never a free number into ffmpeg
    if job.media.mode == "native" and height is None:
        return await serve_range(request, job, native_type(job))
    try:
        t = float(request.query.get("t", "0"))
    except ValueError:
        t = 0.0
    t = min(max(t, 0.0), max(job.media.duration - 1, 0.0))
    return await serve_transcode(request, job, t, m.transcodes, height)


async def raw(request: web.Request) -> web.StreamResponse:
    job = request.app[MANAGER].jobs.get(_movie_id(request))
    if job is None or job.path is None or job.status == "error":
        return _json_error(404, "not_found")
    return await serve_range(request, job)


async def subtitle(request: web.Request) -> web.Response:
    mid = _movie_id(request)
    lang = request.match_info["lang"]
    if not LANG.match(lang):
        return _json_error(404, "not_found")
    path = config.SUBS_DIR / mid / f"{lang}.vtt"
    if not path.is_file():
        return _json_error(404, "not_found")
    try:
        offset = float(request.query.get("offset", "0"))
    except ValueError:
        offset = 0.0
    text = await asyncio.to_thread(path.read_text, "utf-8")
    return web.Response(text=shift_vtt(text, max(0.0, offset)), content_type="text/vtt", charset="utf-8")


async def on_startup(app: web.Application) -> None:
    await db.open_pool()
    manager = Manager()
    manager.start()
    app[MANAGER] = manager
    app[CLEANUP] = asyncio.create_task(cleanup_loop(manager))


async def on_cleanup(app: web.Application) -> None:
    app[CLEANUP].cancel()
    await app[MANAGER].stop()
    await db.close_pool()


def create_app() -> web.Application:
    app = web.Application(middlewares=[guard], client_max_size=64 * 1024)
    app.add_routes([
        web.get("/health", health),
        web.post("/jobs/{movie_id}", ensure),
        web.get("/jobs/{movie_id}", status),
        web.delete("/jobs/{movie_id}", delete),
        web.get("/stream/{movie_id}", stream),
        web.get("/internal/raw/{movie_id}", raw),
        web.get("/subs/{movie_id}/{lang}.vtt", subtitle),
    ])
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
    if not config.WORKER_KEY or not config.DATABASE_URL:
        raise SystemExit("WORKER_SHARED_SECRET and DATABASE_URL are required")
    web.run_app(create_app(), host="0.0.0.0", port=config.PORT, print=None, access_log=None)


if __name__ == "__main__":
    main()
