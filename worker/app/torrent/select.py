"""Choose which files of a torrent to download."""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import PurePosixPath

VIDEO_EXT = {
    ".mp4", ".m4v", ".mkv", ".webm", ".avi", ".mpeg", ".mpg", ".mov",
    ".ogv", ".wmv", ".flv", ".ts", ".m2ts", ".divx", ".3gp",
}
SUB_EXT = {".srt", ".vtt"}
MAX_SUB_SIZE = 5 * 1024 * 1024

_LANG_ALIASES = {
    "en": "en", "eng": "en", "english": "en", "asr": "en",
    "fr": "fr", "fre": "fr", "fra": "fr", "french": "fr",
    "es": "es", "spa": "es", "spanish": "es",
    "de": "de", "ger": "de", "deu": "de", "german": "de",
    "it": "it", "ita": "it", "italian": "it",
    "pt": "pt", "por": "pt", "portuguese": "pt",
    "ar": "ar", "ara": "ar", "arabic": "ar",
}


@dataclass(frozen=True)
class TorrentFile:
    index: int
    path: str
    size: int
    pad: bool = False

    @property
    def ext(self) -> str:
        return PurePosixPath(self.path).suffix.lower()

    @property
    def name(self) -> str:
        return PurePosixPath(self.path).name


def choose_video(files: list[TorrentFile], prefer: str | None = None) -> TorrentFile | None:
    videos = [f for f in files if not f.pad and f.ext in VIDEO_EXT and f.size > 0]
    if not videos:
        return None
    if prefer:
        for f in videos:
            if f.name == prefer or f.path == prefer:
                return f
    # Derivative "_512kb" files on archive.org are low quality; prefer anything else.
    full = [f for f in videos if "_512kb" not in f.name.lower()] or videos
    return max(full, key=lambda f: f.size)


def choose_subtitles(files: list[TorrentFile]) -> list[TorrentFile]:
    return [f for f in files if not f.pad and f.ext in SUB_EXT and 0 < f.size <= MAX_SUB_SIZE]


def subtitle_lang(name: str) -> str:
    """Guess a 2-letter language from a subtitle file name. archive.org ASR files are English."""
    parts = re.split(r"[._\-\s\[\]()]+", PurePosixPath(name.lower()).stem)
    for part in reversed(parts):
        if part in _LANG_ALIASES:
            return _LANG_ALIASES[part]
    return "en"
