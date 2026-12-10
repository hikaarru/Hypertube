"""ffprobe wrapper and the "can the browser play this natively?" decision."""
from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from typing import Any

NATIVE_MP4_VIDEO = {"h264"}
NATIVE_WEBM_VIDEO = {"vp8", "vp9", "av1"}
NATIVE_MP4_AUDIO = {"aac", "mp3"}
NATIVE_WEBM_AUDIO = {"opus", "vorbis"}


@dataclass
class MediaInfo:
    mode: str  # native | remux | transcode
    duration: float
    bitrate: int  # bits/s
    container: str
    vcodec: str | None
    acodec: str | None
    width: int | None
    height: int | None

    def to_json(self) -> dict[str, Any]:
        return self.__dict__.copy()

    @classmethod
    def from_json(cls, d: dict[str, Any]) -> "MediaInfo":
        return cls(**{k: d.get(k) for k in cls.__dataclass_fields__})  # type: ignore[arg-type]


def decide(info: dict[str, Any], file_size: int) -> MediaInfo:
    fmt = info.get("format", {})
    streams = info.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    vcodec = v.get("codec_name") if v else None
    acodec = a.get("codec_name") if a else None
    fmt_name = fmt.get("format_name", "")
    duration = float(fmt.get("duration") or (v or {}).get("duration") or 0)
    bitrate = int(fmt.get("bit_rate") or 0) or (int(file_size * 8 / duration) if duration else 4_000_000)
    pix = (v or {}).get("pix_fmt", "")

    is_mp4 = "mp4" in fmt_name or "mov" in fmt_name
    is_webm = fmt_name.startswith("matroska,webm") and vcodec in NATIVE_WEBM_VIDEO and (acodec in NATIVE_WEBM_AUDIO or acodec is None)
    h264_ok = vcodec == "h264" and pix in ("yuv420p", "yuvj420p")

    if is_mp4 and h264_ok and (acodec in NATIVE_MP4_AUDIO or acodec is None):
        mode, container = "native", "mp4"
    elif is_webm:
        mode, container = "native", "webm"
    elif h264_ok:
        mode, container = "remux", fmt_name.split(",")[0]
    else:
        mode, container = "transcode", fmt_name.split(",")[0]
    return MediaInfo(
        mode=mode,
        duration=duration,
        bitrate=bitrate,
        container=container,
        vcodec=vcodec,
        acodec=acodec,
        width=(v or {}).get("width"),
        height=(v or {}).get("height"),
    )


async def ffprobe(url: str, timeout: float = 180) -> dict[str, Any]:
    proc = await asyncio.create_subprocess_exec(
        "ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", url,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise RuntimeError("probe_timeout")
    if proc.returncode != 0:
        raise RuntimeError(f"probe_failed: {err.decode(errors='replace')[:200]}")
    return json.loads(out)
