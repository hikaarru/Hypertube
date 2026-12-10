"""Our playback-aware piece scheduler.

libtorrent only downloads; *we* decide what matters for playback:
  * head + tail pieces first (container headers, MP4 moov / MKV cues),
  * a moving deadline window ahead of the current read position,
  * piece priorities back the deadlines up: urgent pieces 7, the rest of the file 1
    (web seeds ignore deadlines once their HTTP request queue is full, priorities still apply),
  * everything else is fetched in libtorrent's normal rarest-first order.
We deliberately do not use libtorrent's sequential_download flag.
"""
from __future__ import annotations

from typing import Protocol

from .pieces import FileSpan

HEAD_BYTES = 4 * 1024 * 1024
TAIL_BYTES = 2 * 1024 * 1024
WINDOW_BYTES = 24 * 1024 * 1024
STEP_MS = 60  # deadline spacing between consecutive window pieces
URGENT, NORMAL = 7, 1


class PieceHandle(Protocol):
    def have_piece(self, piece: int) -> bool: ...
    def set_piece_deadline(self, piece: int, deadline: int) -> None: ...
    def clear_piece_deadlines(self) -> None: ...
    def prioritize_pieces(self, prios: list[tuple[int, int]]) -> None: ...


class Scheduler:
    def __init__(self, handle: PieceHandle, span: FileSpan) -> None:
        self.h = handle
        self.span = span
        self.window = max(4, WINDOW_BYTES // span.piece_len)
        self._focus: int | None = None
        self._urgent: set[int] = set()

    def _set_urgent(self, pieces: list[int]) -> None:
        """Raise `pieces` to URGENT and put the previous urgent set back to NORMAL."""
        new = {p for p in pieces if not self.h.have_piece(p)}
        changes = [(p, NORMAL) for p in self._urgent - new] + [(p, URGENT) for p in new - self._urgent]
        if changes:
            self.h.prioritize_pieces(changes)
        self._urgent = new

    def prime(self) -> list[int]:
        """Ask for head and tail first. Returns the pieces we need before probing."""
        wanted = sorted(set(self.span.head(HEAD_BYTES)) | set(self.span.tail(TAIL_BYTES)))
        self.h.prioritize_pieces([(p, NORMAL) for p in range(self.span.first_piece, self.span.last_piece + 1)])
        self._set_urgent(wanted)
        for i, p in enumerate(wanted):
            if not self.h.have_piece(p):
                self.h.set_piece_deadline(p, i * 10)
        return wanted

    def focus(self, pos: int) -> None:
        """Called by readers: move the deadline window to `pos`."""
        piece = self.span.piece_at(pos)
        if self._focus is not None and self._focus <= piece < self._focus + 2:
            return  # same neighbourhood, nothing to do
        if self._focus is not None and not (self._focus - 2 <= piece <= self._focus + self.window):
            # A seek: drop stale deadlines so they do not compete with the new spot.
            self.h.clear_piece_deadlines()
        self._focus = piece
        last = min(self.span.last_piece, piece + self.window)
        self._set_urgent(list(range(piece, last + 1)))
        for i, p in enumerate(range(piece, last + 1)):
            if not self.h.have_piece(p):
                self.h.set_piece_deadline(p, i * STEP_MS)
