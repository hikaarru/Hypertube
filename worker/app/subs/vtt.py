"""SubRip -> WebVTT conversion and timeline shifting."""
from __future__ import annotations

import re

_TS = r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})"
_CUE_TIME = re.compile(rf"^\s*{_TS}\s*-->\s*{_TS}(.*)$")
_ALLOWED_TAGS = re.compile(r"<(?!/?(?:i|b|u)>)[^>]*>", re.IGNORECASE)


def decode_text(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _to_ms(h: str, m: str, s: str, ms: str) -> int:
    return ((int(h) * 60 + int(m)) * 60 + int(s)) * 1000 + int(ms.ljust(3, "0"))


def _fmt(ms: int) -> str:
    ms = max(ms, 0)
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def srt_to_vtt(text: str) -> str:
    """Convert SRT (or already-VTT) text to clean WebVTT."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    out = ["WEBVTT", ""]
    blocks = re.split(r"\n{2,}", text.strip())
    for block in blocks:
        lines = [ln for ln in block.split("\n")]
        if lines and lines[0].strip().upper().startswith("WEBVTT"):
            continue
        # find the timing line
        idx = next((i for i, ln in enumerate(lines) if _CUE_TIME.match(ln)), None)
        if idx is None:
            continue
        m = _CUE_TIME.match(lines[idx])
        assert m
        start = _to_ms(*m.group(1, 2, 3, 4))
        end = _to_ms(*m.group(5, 6, 7, 8))
        if end <= start:
            continue
        payload = [_ALLOWED_TAGS.sub("", ln).replace("-->", "->") for ln in lines[idx + 1 :]]
        payload = [ln for ln in payload if ln.strip()]
        if not payload:
            continue
        out.append(f"{_fmt(start)} --> {_fmt(end)}")
        out.extend(payload)
        out.append("")
    return "\n".join(out) + "\n"


def shift_vtt(vtt: str, offset_s: float) -> str:
    """Move all cues `offset_s` seconds earlier (used after a transcode seek)."""
    if offset_s <= 0:
        return vtt
    off = int(round(offset_s * 1000))
    out: list[str] = []
    blocks = vtt.split("\n\n")
    for block in blocks:
        lines = block.split("\n")
        idx = next((i for i, ln in enumerate(lines) if _CUE_TIME.match(ln)), None)
        if idx is None:
            out.append(block)
            continue
        m = _CUE_TIME.match(lines[idx])
        assert m
        start = _to_ms(*m.group(1, 2, 3, 4)) - off
        end = _to_ms(*m.group(5, 6, 7, 8)) - off
        if end <= 0:
            continue
        lines[idx] = f"{_fmt(start)} --> {_fmt(end)}"
        out.append("\n".join(lines))
    return "\n\n".join(out)
