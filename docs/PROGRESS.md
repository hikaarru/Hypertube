# Progress

## Done
- **Phase 0, plan** (2026-12-09): requirement matrix, architecture, risks. Live source checks found legittorrents dead and PDT swarms dead, so PDT plays through the matched archive.org torrent.
- **Phase 1, spike**: libtorrent 2.0.11 wheel in Docker, our scheduler, range server, buffer gate, ffmpeg fMP4 pipeline. Offline integration test: a local seeder plays an MKV with seek and subtitles.
- **Phase 2, users**: register and login (argon2id), sessions, reset by email (Mailpit), OAuth 42/GitHub/Google (authorization code + PKCE), profile editing, avatars (sharp re-encode), i18n en/fr/es.
- **Phase 3, library**: archive.org legal catalog (6,829 titles) plus the PDT mirror (954 titles, matched to archive.org), live search on both, TMDb enrichment, infinite scroll, sort and filter, watched badges.
- **Phase 4, video**: play endpoint, worker jobs, PDT → archive.org fallback, native/remux/transcode, subtitles (torrent + OpenSubtitles), 30-day cleanup and disk cap.
- **Phase 5, REST API**: OAuth2 client credentials, every route in the subject, 404 catch-all, 405 + `Allow` on every resource, `docs/API.md`.
- **Phase 6, UI and stack**: production Docker images, nginx front proxy, `make env/up/test`, Playwright on Chromium + Firefox + mobile with a console guard.
- **Phase 7, audit (first pass)**:
  - CSRF: Origin check applies to cookie requests; foreign Origin refused everywhere (login CSRF).
  - Changing email or password now needs the current password.
  - Rate limits keyed on the real client IP (nginx overwrites `X-Forwarded-For`).
  - zod jitless mode, so the CSP (no `unsafe-eval`) logs nothing in Firefox.
  - Client disconnects from the stream no longer log errors.
  - Live archive.org playback fixed: the libtorrent wheel needed the system CA bundle for HTTPS web seeds; the per-file redirect problem was fixed by adding the storage node as a web seed; urgent pieces now also get priorities.

- **Phase 8, bonus**:
  - B2: resolutions 240p–1080p (`?h=`, whitelisted, never above the source) with a quality menu in the player.
  - B3: MediaStream mode, checked by e2e.
  - B4: admin add/delete films, API-tested.
  - B1: Google OAuth is coded; it needs keys to verify.
- **Audit, second pass**:
  - Login `next` redirect restricted to local paths (`//host` refused).
  - Worker integration test made fully offline (stubbed archive.org lookup); 0 failures in 20 runs.
  - Card links no longer prefetch every visible film (that saves bandwidth and avoids Firefox console warnings).

## Test status (2026-12-10, `make test`)
- `make check-deps` ✅
- Lint and typecheck: 0 warnings ✅
- Worker pytest: 31 ✅ (stable: 0 failures in 20 repeated runs)
- Web unit + API: 56 ✅
- Playwright: 26 ✅ (Chromium, Firefox, mobile; real playback, seek, quality switch and MediaStream mode on an archive.org film; 78/78 over 3 repeats)
- Server logs (web, worker, proxy, db) after the full run: 0 errors or warnings ✅

## Next
- Needs from you: OAuth keys (42, GitHub, Google), `TMDB_API_KEY`, `OPENSUBTITLES_API_KEY`. Then verify the real OAuth sign-in and subtitles.

## Known issues / limits
- archive.org throughput varies a lot (7 KB/s to 15 MB/s measured on the same day).
- PDT swarms have no seeders today, so every PDT title plays from the archive.org fallback.
