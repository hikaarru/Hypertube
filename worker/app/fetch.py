"""Outbound HTTP limited to an allowlist of hosts, with size caps and manual redirects."""
from __future__ import annotations

from urllib.parse import urljoin, urlsplit

import aiohttp

from . import config

USER_AGENT = "Hypertube/1.0 (school project)"


class FetchError(Exception):
    pass


def host_allowed(url: str) -> bool:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        return False
    if parts.port not in (None, 80, 443):
        return False
    host = parts.hostname.lower().rstrip(".")
    return any(host == h or host.endswith("." + h) for h in config.ALLOWED_FETCH_HOSTS)


async def fetch_bytes(url: str, max_bytes: int, timeout: float = 30, headers: dict[str, str] | None = None) -> bytes:
    hdrs = {"User-Agent": USER_AGENT, **(headers or {})}
    t = aiohttp.ClientTimeout(total=timeout)
    async with aiohttp.ClientSession(timeout=t) as s:
        for _ in range(6):
            if not host_allowed(url):
                raise FetchError("host_not_allowed")
            async with s.get(url, headers=hdrs, allow_redirects=False) as r:
                if r.status in (301, 302, 303, 307, 308):
                    loc = r.headers.get("Location")
                    if not loc:
                        raise FetchError("bad_redirect")
                    url = urljoin(url, loc)
                    continue
                if r.status != 200:
                    raise FetchError(f"http_{r.status}")
                if r.content_length and r.content_length > max_bytes:
                    raise FetchError("too_large")
                buf = bytearray()
                async for chunk in r.content.iter_chunked(65536):
                    buf += chunk
                    if len(buf) > max_bytes:
                        raise FetchError("too_large")
                return bytes(buf)
        raise FetchError("too_many_redirects")


async def resolve_redirect(url: str, timeout: float = 20) -> str:
    """Follow redirects with HEAD requests (allowlisted hosts only) and return the final URL."""
    t = aiohttp.ClientTimeout(total=timeout)
    async with aiohttp.ClientSession(timeout=t) as s:
        for _ in range(6):
            if not host_allowed(url):
                raise FetchError("host_not_allowed")
            async with s.head(url, headers={"User-Agent": USER_AGENT}, allow_redirects=False) as r:
                if r.status in (301, 302, 303, 307, 308):
                    loc = r.headers.get("Location")
                    if not loc:
                        raise FetchError("bad_redirect")
                    url = urljoin(url, loc)
                    continue
                if r.status != 200:
                    raise FetchError(f"http_{r.status}")
                return url
        raise FetchError("too_many_redirects")
