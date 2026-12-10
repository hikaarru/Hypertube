# Defense notes

## 1. Is libtorrent allowed?
The subject bans "libraries that are used to create a video stream from a torrent" (webtorrent, pulsar, peerflix).

- **libtorrent (rasterbar) 2.0** is a BitTorrent protocol library. It handles peers, pieces, hashing and disk I/O. It has **no HTTP server, no streaming API and no media handling**. All it does is download.
- **What we wrote ourselves** (show these files):

| What | Where |
|---|---|
| Playback piece scheduler: head and tail first, then an urgent window that follows the read position (deadlines **and** piece priorities). We do **not** use `set_sequential_download`. | `worker/app/torrent/scheduler.py` |
| Byte offset ↔ piece mapping, contiguous verified bytes | `worker/app/torrent/pieces.py` |
| Waiting for verified pieces, reading only hashed data from disk | `worker/app/torrent/manager.py` (`Job.wait_piece`, `Job.read`) |
| Buffer gate: probe, then wait until `bitrate × BUFFER_SECONDS` are contiguous | `manager.py` (`_buffer`) |
| HTTP range server (206, `Content-Range`, 416) | `worker/app/stream/ranges.py`, `worker/app/stream/server.py` |
| Native, remux or transcode decision (ffprobe) | `worker/app/stream/probe.py` (`decide`) |
| On-the-fly conversion to fragmented MP4, seek with `?t=` | `worker/app/stream/transcode.py`, `server.py` (`serve_transcode`) |
| PDT swarm attempt, then fallback to the archive.org torrent | `manager.py` (`_start_torrent`, `_wait_for_swarm`) |
| SRT → WebVTT and the time shift after a seek | `worker/app/subs/vtt.py` |
| 30-day cleanup and disk cap | `worker/app/jobs/cleanup.py` |

- ffmpeg reads the movie from **our own range server** on loopback (`/internal/raw/:id`). Every byte it sees has passed our piece checks, and its seeks turn into range requests that move our urgent window.
- `make check-deps` greps the dependency files for the banned libraries.
- **Risk.** An evaluator could read "anything that touches torrents" broadly. Our answer: the subject allows any library except those that make streams, and it requires the data to come through BitTorrent. Writing a BitTorrent stack ourselves isn't asked. Point to the table above.

### Web seeds (BEP-19) are part of BitTorrent
archive.org torrents list HTTP web seeds. libtorrent downloads pieces from them and **verifies each piece against the torrent's SHA-1 hashes** like any other peer. The worker never downloads a movie file outside the torrent client.

We found and fixed one real problem. archive.org's web seed (`https://archive.org/download/`) redirects **per file** to a storage node, so libtorrent ends up with one web seed per file. The last piece of a movie is shared with the small metadata files that follow it, so no single seed had that piece, and an MP4 whose index (`moov`) sits at the end never started. The worker now resolves the storage node once with a HEAD request (allowlisted hosts only) and adds it as an extra web seed (`manager.py`, `_archive_node`). Since then, a 310 MB film downloads in about 20 s.

We also cap `urlseed_max_request_bytes` at 2 MiB, so urgent pieces don't wait behind a 16 MiB HTTP request.

## 2. Legal sources (checked 2026-12-09)
| Source | State | Notes |
|---|---|---|
| legittorrents.info | **Dead.** The site shows "RIP Legit Torrents 2005-2023" and its listings return 404 | Not usable |
| publicdomaintorrents.info | Live: 954 titles mirrored, a `.torrent` per title | Tracker scrape found **0 seeders on 7 of 7** sampled; no web seeds |
| archive.org | Live | Filter: `collection:feature_films` and (a public-domain licence with year ≤ 1963, or a CC-BY licence). This leaves 6,829 titles, plus a denylist of false public-domain claims |

At play time a PDT title first tries its own swarm (tracker + DHT) for `PDT_SWARM_TIMEOUT_S` seconds. If that fails, it uses the matched archive.org torrent. PDT titles with no archive.org match are hidden. The source shows on every card, and the worker logs which swarm served the film.

## 3. Security, where to look
| Threat | Defense | Code |
|---|---|---|
| Plain-text passwords | argon2id (19 MiB, t=2). Dummy hashing on unknown users keeps timing even | `web/src/lib/auth/password.ts` |
| Weak passwords | ≥ 8 chars, letters + digits, common-password list | `web/src/lib/validation.ts` |
| SQL injection | Tagged templates only (bind parameters). Sort columns come from a whitelist (`zod` enum) | `web/src/lib/movies.ts`, every `sql\`…\`` |
| XSS | React escapes all text; no `dangerouslySetInnerHTML`. CSP uses a per-request nonce with `strict-dynamic`, no `unsafe-eval`. Names reject `<>` | `web/src/proxy.ts`, `next.config.ts` |
| CSRF | `SameSite=Lax` httpOnly cookie. Mutating requests carrying the cookie must come from our origin, and any request with a foreign `Origin` is refused (this also blocks login CSRF) | `web/src/proxy.ts` |
| Session theft | Random 256-bit tokens, stored as SHA-256 hashes. A password change revokes other sessions. Changing email or password requires the current password | `web/src/lib/auth/session.ts`, `api/users/[id]` |
| Brute force | Rate limits stored in Postgres: login (per user and per IP), register, reset, token, comments, profile changes | `web/src/lib/security/ratelimit.ts` |
| Upload attacks | 2 MB cap, magic-byte check, then **re-encoded** by sharp to 256 px WebP with a random UUID name. SVG is refused. Files are served only by a UUID regex route | `web/src/lib/upload.ts`, `app/avatars/[file]/route.ts` |
| SSRF (avatar URL) | http(s) only, every resolved IP checked (private, loopback, link-local, CGNAT, IPv6 ULA, mapped IPv4), manual redirects, size cap | `web/src/lib/security/safe-fetch.ts`, `ip.ts` |
| Path traversal | Media paths resolved and checked to stay under the movie folder; avatars served by UUID only | `manager.py` (`bad_path`), avatars route |
| Command injection | ffmpeg/ffprobe get an argv list (`create_subprocess_exec`), never a shell; inputs are numbers and our own URL | `worker/app/stream/transcode.py` |
| Worker exposure | Internal network only; shared secret header; the raw endpoint accepts loopback with a token only | `worker/app/main.py` (`guard`) |
| Email leak | `email` is returned only to its owner | `web/src/lib/users.ts` (`toPublicUser`) |
| Secrets | Only in `.env` (gitignored); `make env` generates them | `.env.example`, `Makefile` |

## 4. Demo script (about 10 min)
1. `make env` (first time), `make up`, open http://localhost:3000.
2. Register. Show the field errors, then a weak password being refused. Log out with one click and log back in with the username.
3. Forgot password: open Mailpit at http://localhost:8025, follow the link, set a new password.
4. Library: the popular list first, then scroll (infinite, no "next" link), search "chaplin" (sorted by name, both sources), filter by genre and year, sort by rating.
5. Open a film: details, comments (post one containing `<script>`, which shows as text). Press **Play**. Show buffering progress, swarm, peers and rate, and that playback starts before the download ends (`progress` < 1 in the network tab). Seek far ahead.
6. Bonus: in the player bar, pick a lower **Quality** (for example 360p). The worker re-encodes from the current position (`?h=`). Tick **MediaStream mode**: the video is captured with `captureStream()` and played from a `MediaStream`.
7. Pick an MKV or AVI title (`VIDEO_QUALITY=original` forces originals). Show "converted on the fly", seek (ffmpeg restarts at `?t=`), subtitles.
8. Back in the library the film is marked as watched. Open another user's profile: no email shown.
9. Footer: switch the language to Français or Español.
10. API: Settings → API clients → create. Then `curl` the token and call `/api/users`, `/api/movies`, comments CRUD, 403 on someone else's comment, 405 + `Allow`, 404 (see `docs/API.md`).
11. `make test`: dependency check, lint, worker tests, unit and API tests, and Chromium + Firefox + mobile tests that fail on any console message.

## 5. Likely evaluator questions
- **How does it play before the download ends?** The scheduler makes the head and tail pieces urgent, ffprobe reads them through our range server, and then we wait for about 30 s of contiguous data. The browser's range requests are served from verified pieces, and each read moves the urgent window.
- **What happens with an MKV?** `decide()` sees codecs or a container the browser can't play. `serve_transcode` runs ffmpeg from our loopback range server and outputs fragmented MP4 (H.264/AAC), or just remuxes when the codecs are already fine. A seek starts a new ffmpeg at `-ss t`.
- **When is a movie deleted?** The hourly job deletes films whose last view (or download) is older than 30 days, and also the oldest films when the disk cap is exceeded. Complete files are otherwise kept and served directly.
- **Subtitles?** English is always fetched, plus the viewer's language if it differs from the film's language. Sources: subtitle files inside the torrent, then OpenSubtitles (needs a key). Converted to WebVTT.
- **Why RESTful?** See `docs/API.md`, last section.
- **Where are secrets?** `.env` only (gitignored). `.env.example` documents each key.
- **Why is the archive.org speed different from a browser download?** It isn't: libtorrent uses the same HTTP storage nodes as web seeds. The PDT swarms themselves have no seeders.

## 6. Risks and limits
1. libtorrent interpretation (see §1).
2. archive.org speed varies a lot during the day (we measured 7 KB/s to 15 MB/s). `VIDEO_QUALITY=low|balanced|original` picks the file size.
3. OAuth (42/GitHub/Google), TMDb and OpenSubtitles need keys in `.env`. Without them, login buttons explain they are unavailable, ratings come from the source and subtitles come only from torrents.
4. PDT swarms are dead today, so PDT titles play from the archive.org fallback.
