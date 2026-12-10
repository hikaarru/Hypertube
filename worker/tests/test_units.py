from datetime import datetime, timedelta, timezone

import pytest

from app.jobs.cleanup import cutoff
from app.fetch import host_allowed
from app.stream.probe import decide
from app.stream.ranges import RangeNotSatisfiable, parse_range
from app.stream.transcode import build_args, qualities
from app.subs.vtt import shift_vtt, srt_to_vtt
from app.torrent.pieces import FileSpan
from app.torrent.scheduler import Scheduler
from app.torrent.select import TorrentFile, choose_subtitles, choose_video, subtitle_lang


# ---- pieces ---------------------------------------------------------------
def test_span_piece_math():
    s = FileSpan(offset=1000, size=10_000, piece_len=1024)
    assert s.first_piece == 0 and s.last_piece == (1000 + 9999) // 1024
    assert list(s.pieces_for(0, 24)) == [0]
    assert list(s.pieces_for(24, 1)) == [1]  # byte 1024 of the torrent
    assert list(s.pieces_for(9999, 100)) == [s.last_piece]
    assert list(s.pieces_for(0, 0)) == []


def test_contiguous_bytes_stops_at_gap():
    s = FileSpan(offset=0, size=10 * 1024, piece_len=1024)
    have = {0, 1, 2, 4}
    assert s.contiguous_bytes(lambda p: p in have) == 3 * 1024
    assert s.contiguous_bytes(lambda p: True) == s.size


# ---- scheduler ------------------------------------------------------------
class FakeHandle:
    def __init__(self, have=()):
        self.have = set(have)
        self.deadlines: dict[int, int] = {}
        self.prio: dict[int, int] = {}
        self.cleared = 0

    def have_piece(self, p):
        return p in self.have

    def set_piece_deadline(self, p, ms):
        self.deadlines[p] = ms

    def clear_piece_deadlines(self):
        self.cleared += 1
        self.deadlines.clear()

    def prioritize_pieces(self, prios):
        for p, v in prios:
            self.prio[p] = v


def test_scheduler_primes_head_and_tail():
    span = FileSpan(0, 100 * 1024 * 1024, 1024 * 1024)
    h = FakeHandle()
    wanted = Scheduler(h, span).prime()
    assert 0 in wanted and 3 in wanted and 99 in wanted and 50 not in wanted
    assert h.deadlines[0] == 0
    assert h.prio[0] == 7 and h.prio[99] == 7 and h.prio[50] == 1  # priorities back the deadlines up


def test_scheduler_window_and_seek_clears_deadlines():
    span = FileSpan(0, 200 * 1024 * 1024, 1024 * 1024)
    h = FakeHandle(have={10})
    sch = Scheduler(h, span)
    sch.focus(0)
    assert 0 in h.deadlines and 10 not in h.deadlines and sch.window in h.deadlines
    assert h.deadlines[1] > h.deadlines[0]
    sch.focus(150 * 1024 * 1024)  # far seek
    assert h.cleared == 1 and 150 in h.deadlines and 0 not in h.deadlines
    assert h.prio[150] == 7 and h.prio[0] == 1  # the old window went back to normal


# ---- file selection ---------------------------------------------------------
def test_choose_video_prefers_named_then_largest_non_512kb():
    files = [
        TorrentFile(0, "x/a_512kb.mp4", 900),
        TorrentFile(1, "x/a.mkv", 800),
        TorrentFile(2, "x/a.asr.srt", 10),
        TorrentFile(3, "x/.pad/1", 5000, pad=True),
    ]
    assert choose_video(files).index == 1
    assert choose_video(files, prefer="a_512kb.mp4").index == 0
    assert [f.index for f in choose_subtitles(files)] == [2]
    assert choose_video([TorrentFile(0, "readme.txt", 5)]) is None


@pytest.mark.parametrize("name,lang", [
    ("Movie.asr.srt", "en"), ("Movie.fr.srt", "fr"), ("Movie_French.srt", "fr"),
    ("Movie.spa.srt", "es"), ("movie.srt", "en"),
])
def test_subtitle_lang(name, lang):
    assert subtitle_lang(name) == lang


# ---- ranges -----------------------------------------------------------------
def test_parse_range():
    assert parse_range(None, 100) is None
    assert parse_range("bytes=0-", 100) == (0, 99)
    assert parse_range("bytes=10-19", 100) == (10, 19)
    assert parse_range("bytes=90-500", 100) == (90, 99)
    assert parse_range("bytes=-10", 100) == (90, 99)
    assert parse_range("bytes=0-1,5-6", 100) is None
    assert parse_range("items=1-2", 100) is None
    with pytest.raises(RangeNotSatisfiable):
        parse_range("bytes=100-", 100)


# ---- subtitles --------------------------------------------------------------
SRT = "﻿1\r\n00:00:01,500 --> 00:00:03,000\r\n<font color=red>Hello</font> <i>world</i>\r\n\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nBye\r\n"


def test_srt_to_vtt():
    vtt = srt_to_vtt(SRT)
    assert vtt.startswith("WEBVTT\n")
    assert "00:00:01.500 --> 00:00:03.000" in vtt
    assert "<font" not in vtt and "<i>world</i>" in vtt


def test_shift_vtt_drops_past_cues():
    out = shift_vtt(srt_to_vtt(SRT), 4.0)
    assert "Hello" not in out and "00:00:01.000 --> 00:00:02.000" in out


# ---- probe decision ---------------------------------------------------------
def _info(fmt, v, a, pix="yuv420p"):
    streams = [{"codec_type": "video", "codec_name": v, "pix_fmt": pix, "height": 1080}]
    if a:
        streams.append({"codec_type": "audio", "codec_name": a})
    return {"format": {"format_name": fmt, "duration": "100", "bit_rate": "1000000"}, "streams": streams}


@pytest.mark.parametrize("fmt,v,a,mode", [
    ("mov,mp4,m4a,3gp,3g2,mj2", "h264", "aac", "native"),
    ("matroska,webm", "vp9", "opus", "native"),
    ("matroska,webm", "h264", "aac", "remux"),
    ("matroska,webm", "hevc", "ac3", "transcode"),
    ("avi", "mpeg4", "mp3", "transcode"),
    ("mpeg", "mpeg2video", "mp2", "transcode"),
])
def test_decide(fmt, v, a, mode):
    assert decide(_info(fmt, v, a), 1000).mode == mode


# ---- ffmpeg args ------------------------------------------------------------
def test_build_args_is_argv_without_shell_and_seeks():
    args = build_args("http://127.0.0.1:8000/internal/raw/x?k=t", 12.5, "transcode", 1080)
    assert args[0] == "ffmpeg" and "-ss" in args and args[args.index("-ss") + 1] == "12.500"
    assert args.index("-ss") < args.index("-i")
    assert "libx264" in args and args[-1] == "pipe:1"
    assert "copy" in build_args("u", 0, "remux")
    assert "-ss" not in build_args("u", 0, "remux")
    with pytest.raises(ValueError):
        build_args("u", 0, "native")


def test_quality_ladder_never_upscales():
    assert qualities(1080) == [240, 360, 480, 720]
    assert qualities(480) == [240, 360]
    assert qualities(None) == []
    vf = build_args("u", 0, "transcode", 360, max_height=1080)
    assert "scale=-2:'min(360,ih)'" in vf


# ---- SSRF allowlist ---------------------------------------------------------
@pytest.mark.parametrize("url,ok", [
    ("https://archive.org/download/x/x_archive.torrent", True),
    ("https://ia800.us.archive.org/1/items/x", True),
    ("http://www.publicdomaintorrents.com/bt/x.torrent", True),
    ("https://evilarchive.org/x", False),
    ("http://127.0.0.1/x", False),
    ("https://archive.org:8443/x", False),
    ("https://user:pw@archive.org/x", False),
    ("file:///etc/passwd", False),
])
def test_host_allowed(url, ok):
    assert host_allowed(url) is ok


# ---- retention ----------------------------------------------------------------
def test_cutoff_is_thirty_days():
    now = datetime(2026, 12, 31, tzinfo=timezone.utc)
    assert now - cutoff(now) == timedelta(days=30)
