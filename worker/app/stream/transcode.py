"""On-the-fly conversion to fragmented MP4 (H.264/AAC) that every browser plays.

ffmpeg reads our own range server over loopback HTTP, so its seeks (MKV cues,
-ss input seeking) become range requests that our scheduler turns into piece
deadlines. Arguments are always an argv list: no shell, no user strings.
"""
from __future__ import annotations

# Bonus: resolutions the viewer can pick (never above the source: the scale filter does not upscale).
HEIGHTS = (240, 360, 480, 720, 1080)


def qualities(source_height: int | None) -> list[int]:
    """Heights strictly below the source, offered on top of the original quality."""
    if not source_height:
        return []
    return [h for h in HEIGHTS if h < source_height]


def build_args(input_url: str, start: float, mode: str, height: int | None = None, max_height: int = 720) -> list[str]:
    if mode not in ("remux", "transcode"):
        raise ValueError("mode")
    start = max(0.0, float(start))
    args = [
        "ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error",
        "-seekable", "1", "-rw_timeout", "300000000",
    ]
    if start > 0:
        args += ["-ss", f"{start:.3f}"]
    args += ["-i", input_url, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn"]
    if mode == "remux":
        args += ["-c:v", "copy"]
    else:
        target_h = min(max_height, height or max_height)
        args += [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-profile:v", "high",
            "-vf", f"scale=-2:'min({target_h},ih)'",
            "-g", "48", "-sc_threshold", "0",
        ]
    args += [
        "-c:a", "aac", "-b:a", "160k", "-ac", "2",
        "-movflags", "frag_keyframe+empty_moov+default_base_moof",
        "-f", "mp4", "pipe:1",
    ]
    return args
