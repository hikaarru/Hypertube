# Hypertube REST API

Base URL: `http://localhost:3000/api`. JSON in, JSON out (UTF-8). Every route listed in the subject (III.4) exists, plus a few the web UI uses.

## Authentication

Get a token with OAuth2 **client credentials** (RFC 6749 §4.4). You create the client (id and secret) in **Settings → API clients**. The client is tied to your account, so the token acts as you.

```bash
curl -s -X POST http://localhost:3000/api/oauth/token \
  -H 'Content-Type: application/json' \
  -d '{"grant_type":"client_credentials","client_id":"ht_xxx","client_secret":"yyy"}'
# {"access_token":"…","token_type":"Bearer","expires_in":3600}
```

The endpoint also accepts `application/x-www-form-urlencoded` and HTTP Basic (`-u client_id:client_secret`). `grant_type` is optional. Errors follow RFC 6749 §5.2: `{"error":"invalid_client","error_description":"…"}`.

Then send `Authorization: Bearer <token>` on every call. The browser UI uses the same routes with its `httpOnly` session cookie instead of a token.

```bash
TOKEN=…; H="Authorization: Bearer $TOKEN"
```

## Routes

| Method | Path | Auth | Success | Notes |
|---|---|---|---|---|
| POST | `/oauth/token` | client id + secret | 200 | Bearer token, valid 1 h |
| GET | `/users` | yes | 200 | `[{id, username}]` |
| GET | `/users/:id` | yes | 200 | `{id, username, first_name, last_name, profile_picture_url, language}`; `email` only for yourself |
| PATCH | `/users/:id` | yes, owner | 200 | `username`, `email`, `first_name`, `last_name`, `password` (+`current_password`), `language`, `profile_picture_url` (JSON) or `avatar` (multipart) |
| GET | `/movies` | **no** | 200 | top 50 by popularity: `[{id, name, year, rating, cover}]` |
| GET | `/movies/:id` | yes | 200 | `{id, name, imdb_rating, year, length, available_subtitles, comments_count, summary, genres, director, producer, writer, cast, cover, …}` |
| GET | `/comments` | yes | 200 | latest comments: `[{id, author_id, username, date, comment, movie_id}]` |
| GET | `/comments/:id` | yes | 200 | `{id, comment, username, date, …}` |
| POST | `/comments` | yes | 201 + `Location` | body `{comment, movie_id}` |
| PATCH | `/comments/:id` | yes, author | 200 | body `{comment}` (author and date cannot be changed) |
| DELETE | `/comments/:id` | yes, author | 204 | |
| GET | `/movies/:id/comments` | yes | 200 | comments of one movie |
| POST | `/movies/:id/comments` | yes | 201 + `Location` | body `{comment}` |

Routes the UI also uses: `GET /library` (search, sort, filter, cursor pages), `POST /movies/:id/play` (status, including `qualities`), `GET /movies/:id/stream` (`Range`; `?t=` seek for converted streams; bonus `?h=240|360|480|720|1080` for a lower resolution), `GET /movies/:id/subtitles/:lang`, `PUT /movies/:id/watched`, `/auth/*`, `/oauth/clients`.

Bonus, admin only (usernames listed in `ADMIN_USERNAMES`): `POST /movies` `{archive_id}` adds an archive.org film, `DELETE /movies/:id` removes one. Everyone else gets 403.

### Examples

```bash
curl -s http://localhost:3000/api/movies | head -c 300                       # public
curl -s -H "$H" http://localhost:3000/api/users
curl -s -H "$H" http://localhost:3000/api/users/<id>
curl -s -H "$H" -X PATCH -H 'Content-Type: application/json' \
     -d '{"first_name":"Ada","language":"fr"}' http://localhost:3000/api/users/<my-id>
curl -s -H "$H" -X PATCH -F avatar=@me.png http://localhost:3000/api/users/<my-id>
curl -s -H "$H" http://localhost:3000/api/movies/<movie-id>
curl -s -H "$H" -X POST -H 'Content-Type: application/json' \
     -d '{"comment":"Great film","movie_id":"<movie-id>"}' http://localhost:3000/api/comments
curl -s -H "$H" -X PATCH -H 'Content-Type: application/json' -d '{"comment":"Edited"}' http://localhost:3000/api/comments/<comment-id>
curl -s -H "$H" -X DELETE -i http://localhost:3000/api/comments/<comment-id>
curl -s -H "$H" "http://localhost:3000/api/library?q=chaplin&sort=year&order=asc&genre=Comedy&yearFrom=1914&yearTo=1920"
```

## Errors

There is one error shape for every route:

```json
{ "error": { "code": "validation_failed", "message": "Some fields are invalid", "fields": { "email": "Invalid email address" } } }
```

| Status | When |
|---|---|
| 400 | body is not valid JSON or form data |
| 401 | no or invalid token/session (`WWW-Authenticate: Bearer`) |
| 403 | authenticated but not allowed (another user's profile or comment, admin routes, cross-site request) |
| 404 | unknown route, unknown id, malformed id |
| 405 | method not supported on an existing resource, with an `Allow` header |
| 409 | username or e-mail already taken |
| 413 / 422 | upload too large / validation failed, with per-field messages |
| 429 | rate limit (login, register, reset, token, comments, profile changes) |
| 503 | streaming worker unavailable |

## Why this is RESTful

- **Resources and nouns.** `/users`, `/movies`, `/comments`, and the sub-collection `/movies/:id/comments`. URLs name things, never actions. The one exception is the token endpoint, which OAuth2 defines.
- **Uniform interface.** HTTP methods keep their meaning: GET is safe and idempotent, PATCH is a partial update, DELETE is idempotent, and POST creates and answers **201 Created with a `Location` header**. A PUT on `/movies/:id/watched` sets a state idempotently.
- **Status codes carry the outcome** (table above). An unsupported method on an existing resource gets **405 with `Allow`** (RFC 9110 §15.5.6). Unknown paths get 404.
- **Stateless.** Each request carries its credentials (a Bearer token). The server keeps no conversation state between calls.
- **Representations.** JSON with stable field names. Private fields are filtered per viewer: `email` appears only to its owner. HTML in user input is stored as text and never interpreted.
- **Cacheability is explicit.** Tokens and streams are `no-store`, and static avatars are long-cached with immutable names.
- **Hypermedia hints.** `Location` headers and `links` on movie details (`self`, `comments`).
