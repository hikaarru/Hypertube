"""End-to-end over real BitTorrent, offline.

A second libtorrent session seeds a freshly generated MKV on localhost; our
Manager downloads it through the full pipeline (scheduler, buffer gate, probe)
and the HTTP layer streams it, including the on-the-fly MKV -> fMP4 conversion.
Needs a Postgres reachable through DATABASE_URL (provided by `make test`).
"""
from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import libtorrent as lt
import pytest
from aiohttp.test_utils import TestClient, TestServer

pytestmark = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="needs DATABASE_URL")


def make_mkv(path: Path) -> None:
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=20",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=20",
        "-c:v", "mpeg4", "-q:v", "5", "-c:a", "mp3", str(path),
    ], check=True)
    (path.parent / "sample.en.srt").write_text("1\n00:00:01,000 --> 00:00:03,000\nHello\n")


def make_torrent(src_dir: Path, out: Path) -> None:
    fs = lt.file_storage()
    lt.add_files(fs, str(src_dir))
    ct = lt.create_torrent(fs, 16 * 1024)
    lt.set_piece_hashes(ct, str(src_dir.parent))
    out.write_bytes(lt.bencode(ct.generate()))


@pytest.fixture
async def setup(tmp_path, monkeypatch):
    from app import config, db

    media = tmp_path / "media"
    monkeypatch.setattr(config, "DATA_DIR", media / "data")
    monkeypatch.setattr(config, "TORRENT_DIR", media / "torrents")
    monkeypatch.setattr(config, "SUBS_DIR", media / "subs")
    monkeypatch.setattr(config, "TORRENT_PORT", 0)
    monkeypatch.setattr(config, "BUFFER_SECONDS", 2)

    seed_root = tmp_path / "seed"
    content = seed_root / "film"
    content.mkdir(parents=True)
    make_mkv(content / "sample.mkv")
    tfile = tmp_path / "film.torrent"
    make_torrent(content, tfile)

    seeder = lt.session({"listen_interfaces": "127.0.0.1:0", "enable_dht": False, "enable_lsd": False,
                         "enable_upnp": False, "enable_natpmp": False})
    atp = lt.add_torrent_params()
    atp.ti = lt.torrent_info(str(tfile))
    atp.save_path = str(seed_root)
    sh = seeder.add_torrent(atp)
    for _ in range(100):
        if sh.status().is_seeding:
            break
        await asyncio.sleep(0.1)
    assert sh.status().is_seeding

    await db.open_pool()
    movie_id = str(uuid.uuid4())
    async with db.pool().connection() as conn:
        await conn.execute("INSERT INTO movies (id, source, source_ref, title) VALUES (%s, 'archive', %s, 'Test')",
                           (movie_id, movie_id))
    yield {"tfile": tfile, "seeder": seeder, "seed_handle": sh, "movie_id": movie_id, "media": media}
    async with db.pool().connection() as conn:
        await conn.execute("DELETE FROM movies WHERE id = %s", (movie_id,))
    await db.close_pool()
    shutil.rmtree(media, ignore_errors=True)


async def test_download_buffer_stream_and_transcode(setup, monkeypatch):
    from app import config
    from app.main import MANAGER, create_app

    movie_id = setup["movie_id"]
    # Pre-place the .torrent so no network fetch happens; the "source" is the local seeder.
    tdir = config.TORRENT_DIR / movie_id
    tdir.mkdir(parents=True)
    shutil.copy(setup["tfile"], tdir / "archive.torrent")

    app = create_app()
    app.on_startup.clear()
    app.on_cleanup.clear()
    from app.torrent.manager import Manager

    async def no_node(self, identifier):  # offline test: no archive.org storage-node lookup
        return None

    monkeypatch.setattr(Manager, "_archive_node", no_node)
    manager = Manager()
    manager.start()
    app[MANAGER] = manager
    server = TestServer(app, port=0)
    client = TestClient(server)
    await client.start_server()
    monkeypatch.setattr(config, "PORT", server.port)
    try:
        hdr = {"X-Worker-Key": config.WORKER_KEY}
        r = await client.post(f"/jobs/{movie_id}", headers=hdr,
                              json={"sources": [{"kind": "archive", "torrentUrl": "https://archive.org/x"}]})
        assert r.status == 200
        job = manager.jobs[movie_id]
        # point the new torrent at the local seeder
        for _ in range(100):
            if job.handle is not None:
                break
            await asyncio.sleep(0.1)
        assert job.handle is not None, job.snapshot()
        job.handle.connect_peer(("127.0.0.1", setup["seeder"].listen_port()))

        for _ in range(600):
            snap = (await (await client.get(f"/jobs/{movie_id}", headers=hdr)).json())
            if snap["status"] in ("ready", "error"):
                break
            await asyncio.sleep(0.1)
        assert snap["status"] == "ready", snap
        assert snap["mode"] == "transcode" and snap["duration"] > 19

        # unauthenticated access is refused
        assert (await client.get(f"/stream/{movie_id}")).status == 401

        # transcoded stream starts with an fMP4 header
        r = await client.get(f"/stream/{movie_id}?t=5", headers=hdr)
        assert r.status == 200 and r.headers["Content-Type"] == "video/mp4"
        head = await r.content.read(64)
        assert b"ftyp" in head
        r.close()

        # bonus: a lower resolution on request; out-of-list heights are ignored (no free value reaches ffmpeg)
        assert snap["qualities"] and max(snap["qualities"]) < 10_000
        r = await client.get(f"/stream/{movie_id}?t=2&h={snap['qualities'][0]}", headers=hdr)
        assert r.status == 200 and b"ftyp" in await r.content.read(64)
        r.close()
        r = await client.get(f"/stream/{movie_id}?h=99999;rm", headers=hdr)
        assert r.status == 200
        r.close()

        # wait for completion -> subtitle extracted and file kept
        for _ in range(300):
            if job.complete:
                break
            await asyncio.sleep(0.1)
        assert job.complete and job.handle is None
        for _ in range(50):
            if "en" in job.subtitles:
                break
            await asyncio.sleep(0.1)
        r = await client.get(f"/subs/{movie_id}/en.vtt?offset=0.5", headers=hdr)
        assert r.status == 200 and "00:00:00.500 --> 00:00:02.500" in await r.text()
        assert (await client.get(f"/subs/{movie_id}/..%2Fx.vtt", headers=hdr)).status == 404

        # cleanup: not watched for 31 days -> erased from disk and DB
        from app.jobs.cleanup import cleanup_once
        future = datetime.now(timezone.utc) + timedelta(days=31)
        removed = await cleanup_once(manager, now=future)
        assert movie_id in removed
        assert not (config.DATA_DIR / movie_id).exists()
    finally:
        await manager.stop()
        await client.close()
