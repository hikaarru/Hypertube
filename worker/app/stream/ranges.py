"""HTTP Range header parsing (RFC 9110 §14), single range only."""
from __future__ import annotations

import re

_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


class RangeNotSatisfiable(Exception):
    pass


def parse_range(header: str | None, size: int) -> tuple[int, int] | None:
    """Return inclusive (start, end), or None to send the whole body.

    Multi-range and malformed headers are ignored (whole body), as the RFC allows.
    Raises RangeNotSatisfiable when the range is syntactically valid but outside the file.
    """
    if not header:
        return None
    m = _RANGE.match(header.strip())
    if not m:
        return None
    first, last = m.group(1), m.group(2)
    if first == "" and last == "":
        return None
    if first == "":  # suffix range: last N bytes
        n = int(last)
        if n == 0:
            raise RangeNotSatisfiable()
        return max(0, size - n), size - 1
    start = int(first)
    if start >= size:
        raise RangeNotSatisfiable()
    end = int(last) if last else size - 1
    if end < start:
        return None
    return start, min(end, size - 1)
