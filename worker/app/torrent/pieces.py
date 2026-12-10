"""Pure byte <-> piece arithmetic for one file inside a torrent."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable


@dataclass(frozen=True)
class FileSpan:
    offset: int  # byte offset of the file inside the torrent's concatenated data
    size: int
    piece_len: int

    def __post_init__(self) -> None:
        if self.size <= 0 or self.piece_len <= 0 or self.offset < 0:
            raise ValueError("invalid file span")

    def piece_at(self, pos: int) -> int:
        pos = min(max(pos, 0), self.size - 1)
        return (self.offset + pos) // self.piece_len

    @property
    def first_piece(self) -> int:
        return self.piece_at(0)

    @property
    def last_piece(self) -> int:
        return self.piece_at(self.size - 1)

    def pieces_for(self, start: int, length: int) -> range:
        """Pieces covering file bytes [start, start + length)."""
        if length <= 0:
            return range(0)
        end = min(start + length, self.size) - 1
        return range(self.piece_at(start), self.piece_at(end) + 1)

    def head(self, nbytes: int) -> range:
        return self.pieces_for(0, min(nbytes, self.size))

    def tail(self, nbytes: int) -> range:
        n = min(nbytes, self.size)
        return self.pieces_for(self.size - n, n)

    def contiguous_bytes(self, have: Callable[[int], bool], start: int = 0) -> int:
        """How many bytes from `start` are available without a gap."""
        p = self.piece_at(start)
        while p <= self.last_piece and have(p):
            p += 1
        if p > self.last_piece:
            return self.size - start
        end_of_available = p * self.piece_len - self.offset
        return max(0, end_of_available - start)
