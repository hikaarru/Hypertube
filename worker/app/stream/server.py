"""HTTP handlers that turn a Job into bytes: our own range server and the ffmpeg pipe."""
from __future__ import annotations

import asyncio
import logging
import mimetypes

from aiohttp import web

from ..torrent.manager import Job, JobError, raw_url
from .ranges import RangeNotSatisfiable, parse_range
from .transcode import HEIGHTS, build_args

log = logging.getLogger("worker.stream")
CHUNK = 256 * 1024


async def serve_range(request: web.Request, job: Job, content_type: str | None = None) -> web.StreamResponse:
    size = job.size
    try:
        rng = parse_range(request.headers.get("Range"), size)
    except RangeNotSatisfiable:
        return web.Response(status=416, headers={"Content-Range": f"bytes */{size}"})
    start, end = rng if rng else (0, size - 1)
    ctype = content_type or "application/octet-stream"
    resp = web.StreamResponse(status=206 if rng else 200)
    resp.headers.update({
        "Content-Type": ctype,
        "Accept-Ranges": "bytes",
        "Content-Length": str(end - start + 1),
        "Cache-Control": "no-store",
    })
    if rng:
        resp.headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    await resp.prepare(request)
    if request.method == "HEAD":
        return resp
    pos = start
    try:
        while pos <= end:
            n = min(CHUNK, end - pos + 1)
            data = await job.read(pos, n)
            if not data:
                break
            await resp.write(data)
            pos += len(data)
    except (ConnectionError, asyncio.CancelledError):
        pass  # client went away (seek / tab closed): normal
    except (JobError, asyncio.TimeoutError) as e:
        log.info("stream of %s interrupted: %s", job.movie_id, e)
    return resp


def native_type(job: Job) -> str:
    if job.media and job.media.container == "webm":
        return "video/webm"
    if job.media and job.media.container == "mp4":
        return "video/mp4"
    return mimetypes.guess_type(str(job.path))[0] or "application/octet-stream"


async def serve_transcode(request: web.Request, job: Job, start: float, sem: asyncio.Semaphore,
                          height: int | None = None) -> web.StreamResponse:
    """Converted stream. With `height` (a quality picked by the viewer) the video is always re-encoded,
    even when the file itself is browser-native."""
    assert job.media is not None
    if sem.locked():
        return web.json_response({"error": "busy"}, status=503, headers={"Retry-After": "5"})
    async with sem:
        if height:
            args = build_args(raw_url(job.movie_id), start, "transcode", height, max_height=max(HEIGHTS))
        else:
            args = build_args(raw_url(job.movie_id), start, job.media.mode, job.media.height)
        proc = await asyncio.create_subprocess_exec(
            *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
        )
        assert proc.stdout is not None and proc.stderr is not None
        stderr_task = asyncio.create_task(proc.stderr.read())
        resp = web.StreamResponse(status=200)
        resp.headers.update({"Content-Type": "video/mp4", "Cache-Control": "no-store", "X-Start": f"{start:.3f}"})
        killed = False
        try:
            await resp.prepare(request)
            while True:
                chunk = await proc.stdout.read(CHUNK)
                if not chunk:
                    break
                await resp.write(chunk)
        except (ConnectionError, asyncio.CancelledError):
            killed = True
        finally:
            if proc.returncode is None:
                killed = True
                proc.kill()
            await proc.wait()
            err = await stderr_task
            if proc.returncode not in (0, None) and not killed:
                log.error("ffmpeg failed for %s: %s", job.movie_id, err.decode(errors="replace")[-300:])
        return resp
