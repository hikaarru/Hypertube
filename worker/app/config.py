"""Worker configuration, read once from the environment."""
from __future__ import annotations

import os
import secrets
from pathlib import Path


def _float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


MEDIA_DIR = Path(os.environ.get("MEDIA_DIR", "/media"))
DATA_DIR = MEDIA_DIR / "data"
TORRENT_DIR = MEDIA_DIR / "torrents"
SUBS_DIR = MEDIA_DIR / "subs"

DATABASE_URL = os.environ.get("DATABASE_URL", "")
WORKER_KEY = os.environ.get("WORKER_SHARED_SECRET", "")
PORT = int(os.environ.get("WORKER_PORT", "8000"))
TORRENT_PORT = int(os.environ.get("TORRENT_PORT", "6881"))

# Random per boot: lets local ffmpeg/ffprobe read the raw byte endpoint.
INTERNAL_TOKEN = secrets.token_urlsafe(32)

PDT_SWARM_TIMEOUT_S = _float("PDT_SWARM_TIMEOUT_S", 20)
RETENTION_DAYS = _float("RETENTION_DAYS", 30)
MEDIA_MAX_BYTES = int(_float("MEDIA_MAX_GB", 50) * 1024**3)
MAX_TRANSCODES = int(_float("MAX_TRANSCODES", 4))
PIECE_TIMEOUT_S = _float("PIECE_TIMEOUT_S", 120)
BUFFER_SECONDS = _float("BUFFER_SECONDS", 30)
OPENSUBTITLES_API_KEY = os.environ.get("OPENSUBTITLES_API_KEY", "")

ALLOWED_FETCH_HOSTS = (
    "archive.org",
    "publicdomaintorrents.com",
    "publicdomaintorrents.info",
    "opensubtitles.com",
    "opensubtitles.org",
)
