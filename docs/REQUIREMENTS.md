# Requirement matrix

Source of truth: `docs/subject.pdf` (v7.1). Each subject bullet gets one row: its ID, where it is implemented, and the test that proves it.
Status: ⬜ todo · 🟨 partial · ✅ verified (a test ran green on 2026-12-09).

Test files:
- `worker/tests/test_units.py` and `worker/tests/test_integration.py` (pytest)
- `web/tests/unit/*` (vitest)
- `web/tests/api/auth.test.ts` and `web/tests/api/rest.test.ts` (vitest against the running stack)
- `web/tests/e2e/*.spec.ts` (Playwright: Chromium, Firefox, mobile)

## II. General instructions + V. Eliminatory rules
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| G1 | No library that turns a torrent into a stream | `worker/` (libtorrent for download only) | `make check-deps` | ✅ |
| G2 | Works on the latest Firefox and Chrome | whole app | Playwright `chromium` + `firefox` projects | ✅ |
| G3 | Header, main section and footer | `web/src/app/layout.tsx` | `layout.spec.ts` | ✅ |
| G4 | Usable on mobile and small resolutions | `web/src/app/globals.css` | `layout.spec.ts` on Pixel 7: no horizontal scroll | ✅ |
| G5 | Every form validated; site secure | `web/src/lib/validation.ts` (zod), `web/src/lib/security/*` | `tests/unit`, `tests/api` | ✅ |
| G5a | No plain-text passwords | argon2id, `web/src/lib/auth/password.ts` | `auth.test.ts` (password never returned), code review | ✅ |
| G5b | No HTML/JS injection | React escaping, CSP nonce, names reject `<>` | `app.spec.ts` (XSS comment inert), `rest.test.ts` | ✅ |
| G5c | No unwanted uploads | `web/src/lib/upload.ts` | `rest.test.ts` "avatar uploads" (php, svg, polyglot, 3 MB) | ✅ |
| G5d | No SQL alteration | postgres.js bind parameters; sort whitelist | `auth.test.ts`, `rest.test.ts` (`' OR 1=1--`, `sort=…;DROP`) | ✅ |
| G5e | CSRF, SSRF, traversal, rate limits | `web/src/proxy.ts`, `security/safe-fetch.ts`, avatars route, `ratelimit.ts` | `auth.test.ts` CSRF + 429, `rest.test.ts` SSRF + traversal | ✅ |
| G6 | Secrets only in `.env`, gitignored | `.gitignore`, `.env.example`, `make env` | `git check-ignore .env` | ✅ |
| E1 | No errors or warnings in the server or browser console | whole app | Playwright console guard (any message fails); server logs checked after the run | ✅ |
| E2 | Anything not authorized is forbidden | auth on every route, 403 ownership checks | `rest.test.ts` | ✅ |

## I. Introduction
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| I1 | Videos downloaded over BitTorrent, server side | `worker/app/torrent/manager.py` | `test_integration.py` (local libtorrent swarm), live archive.org run | ✅ |
| I2 | Legal sources only | `web/src/lib/sources/legal.ts`, PDT ↔ archive.org match | `validation.test.ts` "legal filter"; DEFENSE §2 | ✅ |
| I3 | Stream while downloading | scheduler + buffer gate + range server | `test_integration.py` (ready before complete, then streams) | ✅ |

## III.1 User interface
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| U1 | Register: email, username, last name, first name, protected password | `app/(auth)/register`, `api/auth/register` | `auth.test.ts`, `app.spec.ts` | ✅ |
| U2 | OAuth: 42 + another strategy | `lib/oauth/providers.ts`, `api/auth/[provider]` | `auth.test.ts` (start redirect, forged state refused). A real sign-in needs keys in `.env` | 🟨 needs keys |
| U3 | Log in with username and password | `api/auth/login` | `auth.test.ts`, `app.spec.ts` | ✅ |
| U4 | Reset-password email | `api/auth/forgot`, `api/auth/reset`, `lib/mail.ts` | `auth.test.ts` (link read from Mailpit, single use) | ✅ |
| U5 | One-click logout on every page | `components/Header.tsx` | `app.spec.ts`, `auth.test.ts` | ✅ |
| U6 | Preferred language, default English | `users.language`, `lib/i18n` (en/fr/es) | `app.spec.ts` "language preference" | ✅ |
| U7 | Edit email, profile picture and info | `app/settings`, `PATCH /api/users/:id` | `rest.test.ts` | ✅ |
| U8 | View other profiles; email private | `app/users/[id]`, `toPublicUser` | `rest.test.ts`, `app.spec.ts` | ✅ |

## III.2 Library (authenticated only)
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| L1 | Library only for authenticated users | `proxy.ts`, `api/library` | `layout.spec.ts`, `rest.test.ts` | ✅ |
| L2 | Search field + thumbnails | `app/library/LibraryClient.tsx` | `app.spec.ts` | ✅ |
| L3 | Search queries ≥ 2 external sources | `lib/sources/archive.ts`, `lib/sources/pdt.ts`, `catalog.ts` (`searchSources`) | live smoke (logs show both catalogs), `rest.test.ts` | ✅ |
| L4 | Search results sorted by name | `lib/movies.ts` | `rest.test.ts`, `app.spec.ts` | ✅ |
| L5 | Without a search: most popular | `refreshPopular` (archive.org downloads) | `rest.test.ts` | ✅ |
| L6 | Thumbnail: name, year, rating, cover | `components/MovieCard.tsx` | `app.spec.ts` | ✅ (rating needs `TMDB_API_KEY`) |
| L7 | Watched vs unwatched | `watches`, MovieCard badge | `rest.test.ts`, `app.spec.ts` (after playback) | ✅ |
| L8 | Infinite scroll, no next link | IntersectionObserver + cursor | `app.spec.ts` | ✅ |
| L9 | Sort and filter: name, genre, rating, year | `GET /api/library` | `rest.test.ts` | ✅ |

## III.3 Video (authenticated only)
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| V1 | Video section only for authenticated users | `proxy.ts`, stream route | `rest.test.ts` | ✅ |
| V2 | Details: summary, cast, year, length, rating, cover | `app/movies/[id]/page.tsx`, `enrichMovie` (TMDb) | `app.spec.ts` | ✅ (cast and rating need `TMDB_API_KEY`) |
| V3 | Comments: post and list | `api/movies/[id]/comments`, `Comments.tsx` | `rest.test.ts`, `app.spec.ts` | ✅ |
| V4 | Launch the torrent, stream when buffered, non-blocking | `manager.py`, `scheduler.py` | `test_integration.py`, `app.spec.ts` (plays + seeks) | ✅ |
| V5 | Downloaded → kept, no re-download | `_on_finished`, `downloads.status=complete` | `test_integration.py` | ✅ |
| V6 | Unwatched for a month → erased | `worker/app/jobs/cleanup.py` | `test_units.py` (fixed clock) | ✅ |
| V7 | English and preferred-language subtitles | `_collect_subs`, `subs/opensubtitles.py`, `subs/vtt.py` | `test_integration.py` (subs from torrent), `test_units.py` | 🟨 OpenSubtitles needs a key |
| V8 | Convert non-native formats on the fly (mkv minimum) | `stream/probe.py`, `stream/transcode.py` | `test_integration.py` (MKV → fMP4, seek) | ✅ |

## III.4 API (OAuth2, RESTful)
| ID | Subject line | Where | Test | Status |
|---|---|---|---|---|
| A1 | `POST /oauth/token` | `api/oauth/token` | `rest.test.ts` (JSON, form, Basic) | ✅ |
| A2 | `GET /users`, `GET /users/:id` | `api/users` | `rest.test.ts` | ✅ |
| A3 | `PATCH /users/:id`, 403 for others | `api/users/[id]` | `rest.test.ts` | ✅ |
| A4 | `GET /movies` (public), `GET /movies/:id` | `api/movies` | `rest.test.ts` | ✅ |
| A5 | Comments CRUD + `/movies/:id/comments`, 403 on others' | `api/comments`, `api/movies/[id]/comments` | `rest.test.ts` | ✅ |
| A6 | Every other call → proper code | catch-all 404, `methodNotAllowed` (405 + `Allow`) | `rest.test.ts` | ✅ |
| A7 | Evidence the API is RESTful | `docs/API.md` | review | ✅ |

## IV. Bonus
| ID | Idea | Where | Status |
|---|---|---|---|
| B1 | Extra OAuth strategy (Google) | `lib/oauth/providers.ts` | 🟨 code done, needs keys |
| B2 | Multiple resolutions (240p–1080p, never above the source) | `transcode.py` (`HEIGHTS`, `qualities`), `main.py` (`?h=` whitelist), Player quality menu | ✅ `test_units.py`, `test_integration.py`, `app.spec.ts` |
| B3 | MediaStream API playback mode | `app/movies/[id]/Player.tsx` (`captureStream`) | 🟨 code done, manual check |
| B4 | API to add or delete movies (admin) | `POST /api/movies`, `DELETE /api/movies/:id` | ✅ `rest.test.ts` (403 for users; add, illegal id, delete) |
