"""libtorrent session + per-movie jobs.

libtorrent does BitTorrent (peers, web seeds, hashing, disk). Everything that
turns pieces into a playable stream lives in our code: Job.read() waits for the
exact verified pieces a reader needs and moves the Scheduler's deadline window.
"""
from __future__ import annotations

import asyncio
import logging
import shutil
import threading
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import libtorrent as lt

from .. import config, db
from ..fetch import fetch_bytes, resolve_redirect
from ..stream.probe import MediaInfo, decide, ffprobe
from ..stream.transcode import qualities
from ..subs.vtt import decode_text, srt_to_vtt
from .pieces import FileSpan
from .scheduler import Scheduler
from .select import TorrentFile, choose_subtitles, choose_video, subtitle_lang

log = logging.getLogger("worker.torrent")

MAX_TORRENT_FILE = 8 * 1024 * 1024
STALL_TIMEOUT_S = 180


class JobError(Exception):
    pass


def _hash_key(h: lt.torrent_handle) -> str:
    return str(h.info_hashes().v1)


def _pread(path: Path, pos: int, n: int) -> bytes:
    with open(path, "rb") as f:
        f.seek(pos)
        return f.read(n)


class Job:
    def __init__(self, movie_id: str, loop: asyncio.AbstractEventLoop) -> None:
        self.movie_id = movie_id
        self.loop = loop
        self.status = "starting"
        self.error: str | None = None
        self.swarm: str | None = None
        self.handle: lt.torrent_handle | None = None
        self.span: FileSpan | None = None
        self.scheduler: Scheduler | None = None
        self.path: Path | None = None
        self.file_rel: str | None = None
        self.size = 0
        self.complete = False
        self.media: MediaInfo | None = None
        self.progress = 0.0
        self.rate = 0
        self.peers = 0
        self.buffered = 0.0
        self.sub_files: dict[int, str] = {}  # torrent file index -> lang
        self.subs_done: set[int] = set()
        self.subtitles: set[str] = set()
        self.waiters: dict[int, list[asyncio.Future[None]]] = defaultdict(list)
        self.task: asyncio.Task[None] | None = None
        self.last_access = time.monotonic()

    # ---- state -------------------------------------------------------------
    def snapshot(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "error": self.error,
            "swarm": self.swarm,
            "progress": round(1.0 if self.complete else self.progress, 4),
            "downloadRate": self.rate,
            "peers": self.peers,
            "buffered": round(1.0 if self.status == "ready" else self.buffered, 3),
            "mode": self.media.mode if self.media else None,
            "duration": self.media.duration if self.media else None,
            "subtitles": sorted(self.subtitles),
            "qualities": qualities(self.media.height) if self.media else [],
            "complete": self.complete,
        }

    def fail(self, msg: str) -> None:
        self.status = "error"
        self.error = msg
        for futs in self.waiters.values():
            for f in futs:
                if not f.done():
                    f.set_exception(JobError(msg))
        self.waiters.clear()

    # ---- pieces ------------------------------------------------------------
    def have(self, piece: int) -> bool:
        if self.complete:
            return True
        h = self.handle
        return h is not None and h.have_piece(piece)

    def on_piece(self, piece: int) -> None:
        for f in self.waiters.pop(piece, []):
            if not f.done():
                f.set_result(None)

    async def wait_piece(self, piece: int, timeout: float) -> None:
        if self.have(piece):
            return
        if self.status == "error":
            raise JobError(self.error or "error")
        fut: asyncio.Future[None] = self.loop.create_future()
        self.waiters[piece].append(fut)
        if self.have(piece):  # finished between the check and the registration
            self.on_piece(piece)
        await asyncio.wait_for(fut, timeout)

    def contiguous(self) -> int:
        if self.complete:
            return self.size
        if self.span is None:
            return 0
        return self.span.contiguous_bytes(self.have)

    async def read(self, pos: int, n: int) -> bytes:
        """Read file bytes [pos, pos+n), waiting for verified pieces as needed."""
        self.last_access = time.monotonic()
        if self.path is None:
            raise JobError("no_file")
        n = max(0, min(n, self.size - pos))
        if n == 0:
            return b""
        if not self.complete and self.span is not None:
            if self.scheduler is not None:
                self.scheduler.focus(pos)
            for p in self.span.pieces_for(pos, n):
                await self.wait_piece(p, config.PIECE_TIMEOUT_S)
        return await asyncio.to_thread(_pread, self.path, pos, n)


class Manager:
    def __init__(self) -> None:
        self.loop = asyncio.get_running_loop()
        self.session = lt.session({
            "listen_interfaces": f"0.0.0.0:{config.TORRENT_PORT},[::]:{config.TORRENT_PORT}",
            "enable_dht": True,
            "enable_lsd": False,
            "enable_upnp": False,
            "enable_natpmp": False,
            "user_agent": "Hypertube/1.0 libtorrent/2.0",
            "alert_mask": (lt.alert_category.error | lt.alert_category.status
                           | lt.alert_category.storage | lt.alert_category.piece_progress),
            "announce_to_all_trackers": True,
            "announce_to_all_tiers": True,
            # Web seeds merge requests into HTTP ranges of up to 16 MiB by default; smaller ranges
            # let urgent (playback) pieces overtake the queue sooner.
            "urlseed_max_request_bytes": 2 * 1024 * 1024,
            "dht_bootstrap_nodes": "router.bittorrent.com:6881,dht.transmissionbt.com:6881,router.utorrent.com:6881",
        })
        self.jobs: dict[str, Job] = {}
        self.by_hash: dict[str, Job] = {}
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._alert_loop, name="lt-alerts", daemon=True)
        self._tasks: list[asyncio.Task[None]] = []
        self.transcodes = asyncio.Semaphore(config.MAX_TRANSCODES)
        for d in (config.DATA_DIR, config.TORRENT_DIR, config.SUBS_DIR):
            d.mkdir(parents=True, exist_ok=True)

    def start(self) -> None:
        self._thread.start()
        self._tasks.append(asyncio.create_task(self._status_loop()))

    async def stop(self) -> None:
        self._stop.set()
        for t in self._tasks:
            t.cancel()
        for job in self.jobs.values():
            if job.task:
                job.task.cancel()
        await asyncio.to_thread(self._thread.join, 2)

    # ---- libtorrent alert thread -> asyncio ---------------------------------
    def _alert_loop(self) -> None:
        while not self._stop.is_set():
            if self.session.wait_for_alert(500) is None:
                continue
            events: list[tuple[str, str, Any]] = []
            # Alerts are only valid until the next pop: copy plain data out here.
            for a in self.session.pop_alerts():
                if isinstance(a, lt.piece_finished_alert):
                    events.append(("piece", _hash_key(a.handle), a.piece_index))
                elif isinstance(a, lt.torrent_finished_alert):
                    events.append(("finished", _hash_key(a.handle), None))
                elif isinstance(a, (lt.torrent_error_alert, lt.file_error_alert)):
                    events.append(("error", _hash_key(a.handle), a.message()))
            for ev in events:
                self.loop.call_soon_threadsafe(self._on_event, ev)

    def _on_event(self, ev: tuple[str, str, Any]) -> None:
        kind, key, data = ev
        job = self.by_hash.get(key)
        if job is None:
            return
        if kind == "piece":
            job.on_piece(int(data))
        elif kind == "finished":
            spawn(self._on_finished(job), f"finish {job.movie_id}")
        elif kind == "error":
            log.error("torrent error for %s: %s", job.movie_id, data)
            job.fail("torrent_error")

    # ---- public API ---------------------------------------------------------
    async def ensure(self, movie_id: str, req: dict[str, Any]) -> dict[str, Any]:
        job = self.jobs.get(movie_id)
        if job is not None and job.status == "error":
            self._detach(job)
            self.jobs.pop(movie_id, None)
            job = None
        if job is None:
            job = Job(movie_id, self.loop)
            self.jobs[movie_id] = job
            job.task = asyncio.create_task(self._run(job, req))
        job.last_access = time.monotonic()
        return job.snapshot()

    def status(self, movie_id: str) -> dict[str, Any] | None:
        job = self.jobs.get(movie_id)
        return job.snapshot() if job else None

    async def forget(self, movie_id: str) -> None:
        """Stop everything for a movie and delete its files (cleanup / admin delete)."""
        job = self.jobs.pop(movie_id, None)
        if job is not None:
            if job.task and not job.task.done():
                job.task.cancel()
                await asyncio.gather(job.task, return_exceptions=True)
            self._detach(job)
            job.fail("deleted")
        for d in (config.DATA_DIR / movie_id, config.TORRENT_DIR / movie_id, config.SUBS_DIR / movie_id):
            await asyncio.to_thread(shutil.rmtree, d, True)
        await db.delete_download(movie_id)

    # ---- job pipeline -------------------------------------------------------
    async def _run(self, job: Job, req: dict[str, Any]) -> None:
        try:
            job.subtitles = set(await db.list_subtitles(job.movie_id))
            row = await db.get_download(job.movie_id)
            if not (row and row["status"] == "complete" and self._load_complete(job, row)):
                await self._start_torrent(job, req["sources"])
            await self._buffer(job)
            job.status = "ready"
            log.info("movie %s ready (%s, swarm=%s)", job.movie_id, job.media.mode if job.media else "?", job.swarm)
            if req.get("imdbId") and req.get("languages"):
                from ..subs.opensubtitles import fetch_missing  # local import: optional feature
                spawn(fetch_missing(job, req["imdbId"], req["languages"]), f"subs {job.movie_id}")
        except asyncio.CancelledError:
            raise
        except JobError as e:
            job.fail(str(e))
        except Exception as e:  # noqa: BLE001 - surface any failure as job state
            log.error("job %s failed: %r", job.movie_id, e)
            job.fail("internal_error")
            await db.upsert_download(job.movie_id, status="error", error=str(e)[:500])

    def _load_complete(self, job: Job, row: dict[str, Any]) -> bool:
        base = (config.DATA_DIR / job.movie_id).resolve()
        path = (base / row["file_name"]).resolve()
        if base not in path.parents or not path.is_file():
            return False
        job.path, job.file_rel, job.size = path, row["file_name"], path.stat().st_size
        job.swarm, job.complete, job.progress = row["swarm"], True, 1.0
        if row.get("probe"):
            job.media = MediaInfo.from_json(row["probe"])
        return True

    async def _torrent_info(self, job: Job, src: dict[str, Any]) -> lt.torrent_info:
        kind = src["kind"]
        tdir = config.TORRENT_DIR / job.movie_id
        tdir.mkdir(parents=True, exist_ok=True)
        tpath = tdir / f"{kind}.torrent"
        if not tpath.is_file():
            data = await fetch_bytes(src["torrentUrl"], MAX_TORRENT_FILE)
            tpath.write_bytes(data)
        return await asyncio.to_thread(lt.torrent_info, str(tpath))

    async def _start_torrent(self, job: Job, sources: list[dict[str, Any]]) -> None:
        for i, src in enumerate(sources):
            kind = src["kind"]
            job.swarm, job.status = kind, "fetching_torrent"
            try:
                ti = await self._torrent_info(job, src)
            except Exception as e:  # noqa: BLE001
                log.info("torrent file unavailable for %s (%s): %s", job.movie_id, kind, e)
                continue
            fs = ti.files()
            files = [TorrentFile(k, fs.file_path(k), fs.file_size(k), bool(fs.file_flags(k) & fs.flag_pad_file))
                     for k in range(fs.num_files())]
            video = choose_video(files, src.get("preferFile"))
            if video is None:
                continue
            subs = choose_subtitles(files)
            prios = [0] * len(files)
            prios[video.index] = 4
            for s in subs:
                prios[s.index] = 7
            save = config.DATA_DIR / job.movie_id / kind
            save.mkdir(parents=True, exist_ok=True)
            atp = lt.add_torrent_params()
            atp.ti = ti
            atp.save_path = str(save)
            atp.file_priorities = prios
            atp.flags &= ~lt.torrent_flags.auto_managed
            atp.flags &= ~lt.torrent_flags.paused
            if kind == "archive":
                node = await self._archive_node(ti.name())
                if node:
                    atp.url_seeds = [node]
            h = self.session.add_torrent(atp)

            job.handle = h
            self.by_hash[_hash_key(h)] = job
            job.span = FileSpan(fs.file_offset(video.index), video.size, ti.piece_length())
            job.scheduler = Scheduler(h, job.span)
            job.file_rel = f"{kind}/{video.path}"
            job.path = (config.DATA_DIR / job.movie_id / job.file_rel).resolve()
            if (config.DATA_DIR / job.movie_id).resolve() not in job.path.parents:
                raise JobError("bad_path")
            job.size = video.size
            job.sub_files = {s.index: subtitle_lang(s.name) for s in subs}

            is_last = i == len(sources) - 1
            if kind == "pdt" and not is_last:
                job.status = "finding_peers"
                if not await self._wait_for_swarm(job, config.PDT_SWARM_TIMEOUT_S):
                    log.info("no peers on %s swarm for %s, falling back", kind, job.movie_id)
                    self._detach(job)
                    continue
            await db.upsert_download(job.movie_id, swarm=kind, infohash=_hash_key(h), status="downloading",
                                     file_name=job.file_rel, file_size=job.size, progress=0.0, error=None)
            return
        raise JobError("no_source_available")

    async def _archive_node(self, identifier: str) -> str | None:
        """archive.org's url-list points at /download/, which redirects *per file* to a storage node.
        libtorrent then holds one web seed per file, so the piece shared by the movie's last bytes and
        the small metadata files after it can never be fetched. Seeding from the resolved node fixes it."""
        try:
            url = await resolve_redirect(f"https://archive.org/download/{quote(identifier)}/{quote(identifier)}_files.xml", timeout=10)
        except Exception as e:  # noqa: BLE001
            log.info("could not resolve the archive.org storage node for %s: %s", identifier, e)
            return None
        marker = f"/{quote(identifier)}/"
        return url[: url.index(marker) + 1] if marker in url else None

    async def _wait_for_swarm(self, job: Job, timeout: float) -> bool:
        assert job.handle is not None
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            st = job.handle.status()
            if st.total_wanted_done > 0 or st.num_seeds > 0:
                return True
            await asyncio.sleep(0.5)
        return False

    def _detach(self, job: Job) -> None:
        h = job.handle
        if h is not None:
            self.by_hash.pop(_hash_key(h), None)
            try:
                self.session.remove_torrent(h)
            except RuntimeError:
                pass
        job.handle = None
        job.scheduler = None

    async def _buffer(self, job: Job) -> None:
        """Gate playback until enough data is there for a smooth start."""
        job.status = "buffering"
        if not job.complete:
            assert job.scheduler is not None
            needed = job.scheduler.prime()
            try:
                await asyncio.gather(*(job.wait_piece(p, STALL_TIMEOUT_S) for p in needed))
            except TimeoutError:
                raise JobError("stalled") from None
        if job.media is None:
            info = await ffprobe(raw_url(job.movie_id))
            job.media = decide(info, job.size)
            await db.upsert_download(job.movie_id, mode=job.media.mode, duration=job.media.duration,
                                     probe=job.media.to_json())
        if job.complete:
            return
        target = min(job.size, max(8 * 1024 * 1024, int(job.media.bitrate / 8 * config.BUFFER_SECONDS)))
        last_change, last_val = time.monotonic(), -1
        while True:
            have = job.contiguous()
            job.buffered = min(1.0, have / target)
            if have >= target:
                return
            if have != last_val:
                last_val, last_change = have, time.monotonic()
                if job.scheduler is not None:
                    job.scheduler.focus(have)
            elif time.monotonic() - last_change > STALL_TIMEOUT_S:
                raise JobError("stalled")
            await asyncio.sleep(0.5)

    async def _on_finished(self, job: Job) -> None:
        if job.handle is None or job.complete:
            return
        await self._collect_subs(job)
        st = job.handle.status()
        if st.total_wanted_done < st.total_wanted:
            return
        job.complete, job.progress = True, 1.0
        for p in list(job.waiters):
            job.on_piece(p)
        self._detach(job)
        await db.upsert_download(job.movie_id, status="complete", progress=1.0,
                                 completed_at=datetime.now(timezone.utc))
        log.info("movie %s fully downloaded and kept on disk", job.movie_id)

    async def _collect_subs(self, job: Job) -> None:
        h = job.handle
        if h is None or not job.sub_files:
            return
        progress = h.file_progress(lt.torrent_handle.piece_granularity)
        fs = h.torrent_file().files()
        for idx, lang in job.sub_files.items():
            if idx in job.subs_done or progress[idx] < fs.file_size(idx):
                continue
            job.subs_done.add(idx)
            if lang in job.subtitles:
                continue
            src = config.DATA_DIR / job.movie_id / (job.swarm or "") / fs.file_path(idx)
            try:
                text = srt_to_vtt(decode_text(await asyncio.to_thread(src.read_bytes)))
            except OSError:
                continue
            await save_subtitle(job, lang, "torrent", text)

    async def _status_loop(self) -> None:
        while True:
            await asyncio.sleep(2)
            for job in list(self.jobs.values()):
                h = job.handle
                if h is None:
                    continue
                try:
                    st = h.status()
                except RuntimeError:
                    continue
                job.progress = (st.total_wanted_done / st.total_wanted) if st.total_wanted else 0.0
                job.rate = int(st.download_payload_rate)
                job.peers = int(st.num_peers)
                try:
                    await self._collect_subs(job)
                    await db.upsert_download(job.movie_id, progress=job.progress)
                except Exception as e:  # noqa: BLE001
                    log.error("status update failed for %s: %s", job.movie_id, e)


async def save_subtitle(job: Job, lang: str, source: str, vtt_text: str) -> None:
    out_dir = config.SUBS_DIR / job.movie_id
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{lang}.vtt"
    await asyncio.to_thread(out.write_text, vtt_text, "utf-8")
    await db.add_subtitle(job.movie_id, lang, source, str(out))
    job.subtitles.add(lang)


_background: set[asyncio.Task[Any]] = set()


def spawn(coro: Any, name: str) -> None:
    """Run a background coroutine, keep a reference, and log (never swallow) its failure."""
    task = asyncio.create_task(coro, name=name)
    _background.add(task)

    def done(t: asyncio.Task[Any]) -> None:
        _background.discard(t)
        if not t.cancelled() and t.exception() is not None:
            log.error("background task %s failed: %r", name, t.exception())

    task.add_done_callback(done)


def raw_url(movie_id: str) -> str:
    return f"http://127.0.0.1:{config.PORT}/internal/raw/{movie_id}?k={config.INTERNAL_TOKEN}"
