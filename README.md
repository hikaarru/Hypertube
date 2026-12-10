# Hypertube

42 web project: search legal films (archive.org + publicdomaintorrents.info), download them on the server over BitTorrent, and stream them to the browser while they download. MKV/AVI files are converted on the fly.

- **web**: Next.js 16 (TypeScript). UI, REST API, auth (sessions, argon2id, OAuth 42/GitHub/Google), OAuth2 server.
- **worker**: Python 3.12. libtorrent for downloading only, plus **our own** playback piece scheduler, range server, buffer gate and ffmpeg pipeline.
- **db**: Postgres 16. **proxy**: nginx. **mail**: Mailpit (dev SMTP).

## Run it
Requirements: Docker with Compose v2, `make`, `openssl`.

```bash
make env     # once: creates .env from .env.example with random secrets
make up      # builds and starts everything, waits until it is healthy
```
- App: http://localhost:3000. Emails (password reset): http://localhost:8025.
- `make logs`, `make ps`, `make down` (keeps data), `make clean` (deletes all data).
- Open port 6881 (TCP/UDP) on your router for more BitTorrent peers. It's optional, because archive.org torrents also come from web seeds.

## Test it
```bash
make test    # with the stack up
```
This runs, in order:
1. A check for banned torrent-streaming libraries.
2. TypeScript and ESLint, with zero warnings allowed.
3. Worker pytest, which includes a real local swarm streaming an MKV.
4. Web unit and API tests: auth, REST, CSRF, XSS, SQL injection, SSRF, uploads, rate limits.
5. Playwright tests on Chromium, Firefox and a mobile viewport. **Any browser console message fails the run.**

## `.env` keys
| Key | What / where |
|---|---|
| `APP_URL` | Public URL, default `http://localhost:3000` (OAuth redirects and email links use it) |
| `SESSION_SECRET`, `WORKER_SHARED_SECRET`, `POSTGRES_PASSWORD` | Random; `make env` fills them in |
| `FT_CLIENT_ID/SECRET` | https://profile.intra.42.fr/oauth/applications, redirect `$APP_URL/api/auth/42/callback` |
| `GITHUB_CLIENT_ID/SECRET` | https://github.com/settings/developers, redirect `$APP_URL/api/auth/github/callback` |
| `GOOGLE_CLIENT_ID/SECRET` (bonus) | https://console.cloud.google.com/apis/credentials, redirect `$APP_URL/api/auth/google/callback` |
| `TMDB_API_KEY` | https://www.themoviedb.org/settings/api (ratings, cast, posters) |
| `OPENSUBTITLES_API_KEY` | https://www.opensubtitles.com/en/consumers (subtitles not shipped in the torrent) |
| `SMTP_*` | Mailpit by default; any SMTP server works |
| `VIDEO_QUALITY` | `low`, `balanced` (default) or `original` (original uploads, often MKV/AVI, converted on the fly) |
| `PDT_SWARM_TIMEOUT_S` | Seconds to try a publicdomaintorrents swarm before falling back to archive.org (20) |
| `RETENTION_DAYS`, `MEDIA_MAX_GB` | Delete films unwatched for N days (30), and cap disk use |
| `ADMIN_USERNAMES` | Comma-separated usernames allowed to add or delete films through the API (bonus) |

Without the optional keys, the matching feature degrades with a clear message (for example, "42 login not configured").

## Docs
- `docs/API.md`: REST API, curl examples, why it is RESTful
- `docs/ARCHITECTURE.md`: diagrams, streaming sequence, DB schema
- `docs/DEFENSE.md`: evaluation guide (libtorrent, sources, security map, demo script, Q&A)
- `docs/REQUIREMENTS.md`: every subject line → code → test
- `docs/PROGRESS.md`: phase log
