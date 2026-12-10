# Architecture

## Mind map
```mermaid
mindmap
  root((Hypertube))
    web: Next.js + TS
      UI pages
      REST API /api/*
      Auth: sessions, argon2, OAuth 42/GitHub
      OAuth2 server: client_credentials
      Stream proxy, auth gate
    worker: Python
      libtorrent session, download only
      Own piece scheduler
      Range server over verified pieces
      FFmpeg on-the-fly transcode
      Jobs: catalog, TMDb, subtitles, cleanup
    db: Postgres
    mail: Mailpit / SMTP
    Sources
      archive.org: search + torrent with web seeds
      publicdomaintorrents: catalog + swarm, IA fallback
```

## Containers
```mermaid
flowchart LR
  B[Browser] -->|HTTP :3000| N[proxy: nginx]
  C[API client] -->|Bearer token| N
  N --> W[web: Next.js 16]
  W -->|postgres.js, parameterized| D[(Postgres 16)]
  W -->|internal HTTP + X-Worker-Key| K[worker: Python 3.12]
  K --> D
  K -->|BitTorrent: peers, DHT, BEP-19 web seeds| S((Swarms))
  K -->|argv list, no shell| F[ffmpeg / ffprobe]
  F -->|Range requests on loopback| K
  K --> M[(media volume)]
  W --> U[(uploads volume)]
  W --> Mail[mail: Mailpit]
  W & K -->|allowlisted hosts| X[archive.org, PDT, TMDb, OpenSubtitles]
```
- Only `proxy` (:3000), Mailpit's UI (:8025, dev) and the BitTorrent port (6881) are published. `web`, `worker` and `db` are internal.
- nginx sets the real client address (rate limits cannot be dodged with a forged `X-Forwarded-For`) and streams video unbuffered.
- DB access is postgres.js tagged templates (every value is a bind parameter), not an ORM. Migrations are plain SQL in `db/migrations`, applied once by the `migrate` service.

## Streaming sequence
```mermaid
sequenceDiagram
  participant P as Player (browser)
  participant W as web
  participant K as worker
  participant T as libtorrent
  P->>W: POST /api/movies/:id/play (polled every 1.5 s)
  W->>W: session/token check, movie exists, sources (PDT then archive.org)
  W->>K: POST /jobs/:id
  alt file complete on disk
    K-->>W: ready
  else
    K->>T: add PDT torrent (tracker + DHT)
    Note over K,T: no data within PDT_SWARM_TIMEOUT_S: add the matched archive.org torrent<br/>(web seeds + the resolved storage node, see DEFENSE §1)
    K->>T: our scheduler: head + tail pieces urgent (deadline + priority 7)
    K->>K: ffprobe (reads our own range server) → native | remux | transcode
    K->>K: buffer gate: contiguous bytes ≥ bitrate × BUFFER_SECONDS
    K-->>W: buffering {progress, rate, peers, buffered}
  end
  W-->>P: ready + mode + duration + subtitles
  P->>W: GET /api/movies/:id/stream (Range)
  W->>K: GET /stream/:id (Range passed through)
  alt native (H.264/AAC MP4, VP8-9/Opus WebM)
    K->>K: byte range → pieces, wait for verified pieces, read disk
    K-->>P: 206 Partial Content
  else mkv / avi / other codecs
    K->>F: ffmpeg -ss t -i http://127.0.0.1/internal/raw/:id → fragmented MP4
    K-->>P: 200 fMP4 (a seek is a new request with ?t=, subtitles shifted with ?offset=)
  end
  K->>T: every read moves the urgent window (deadlines + priorities) to the read position
  P->>W: PUT /api/movies/:id/watched
```
Every hour a job deletes films not watched for `RETENTION_DAYS` (30) and enforces `MEDIA_MAX_GB`.

## DB schema
```mermaid
erDiagram
  users ||--o{ oauth_accounts : has
  users ||--o{ sessions : has
  users ||--o{ password_resets : has
  users ||--o{ api_clients : owns
  api_clients ||--o{ api_tokens : issues
  users ||--o{ comments : writes
  users ||--o{ watches : has
  movies ||--o{ comments : has
  movies ||--o{ watches : has
  movies ||--o{ movie_people : credits
  movies ||--o| downloads : has
  movies ||--o{ subtitles : has
  users {
    uuid id PK
    citext email UK
    citext username UK
    text first_name
    text last_name
    text password_hash "argon2id, null if OAuth-only"
    text avatar_path
    text language "default en"
    timestamptz created_at
  }
  oauth_accounts {
    uuid user_id FK
    text provider "42|github|google"
    text provider_uid
  }
  sessions {
    bytea id_hash PK
    uuid user_id FK
    timestamptz expires_at
  }
  password_resets {
    bytea token_hash PK
    uuid user_id FK
    timestamptz expires_at
    timestamptz used_at
  }
  api_clients {
    text client_id PK
    text secret_hash
    uuid user_id FK
    text name
  }
  api_tokens {
    bytea token_hash PK
    text client_id FK
    uuid user_id FK
    timestamptz expires_at
  }
  movies {
    uuid id PK
    text source "archive|pdt|manual"
    text source_ref
    text title
    int year
    text imdb_id
    int tmdb_id
    numeric rating
    int runtime_min
    text summary
    text_arr genres
    text poster_url
    bigint popularity
    text original_language
    text ia_fallback_ref
    bool hidden
  }
  movie_people {
    uuid movie_id FK
    text name
    text role "director|producer|cast"
    int ord
  }
  downloads {
    uuid movie_id PK
    text infohash
    text swarm "pdt|ia"
    text status "queued|downloading|complete|error"
    text file_path
    text container
    bigint size
    real progress
    timestamptz completed_at
    timestamptz last_watched_at
  }
  subtitles {
    uuid movie_id FK
    text lang
    text path
  }
  watches {
    uuid user_id PK
    uuid movie_id PK
    timestamptz watched_at
  }
  comments {
    uuid id PK
    uuid user_id FK
    uuid movie_id FK
    text body "1..1000"
    timestamptz created_at
    timestamptz updated_at
  }
```
`rate_limits(key, window_start, count)` stands alone.

## Key decisions
- **Sources.** archive.org `advancedsearch` (`mediatype:movies AND collection:feature_films`, popular = `downloads desc`) and publicdomaintorrents.info (category, top-list and detail pages). PDT swarms are dead (see DEFENSE.md), so each PDT title is matched to an IA item and played from the PDT swarm if it has peers, else from the IA torrent. PDT titles with no IA match are hidden.
- **Search.** Fetch the top N from both sources, upsert into `movies`, then sort, filter and paginate by cursor in SQL.
- **Metadata.** TMDb (rating, cast, crew, genres, runtime, poster), cached in DB.
- **Subtitles.** OpenSubtitles by IMDb id, SRT→WebVTT in the worker.
- **Transcode.** Native mp4/webm with browser codecs is served as-is with byte ranges. Everything else goes through FFmpeg to fragmented MP4 (H.264/AAC), fed from our own piece reader.
- **Cleanup.** A daily job removes files with `last_watched_at` more than 30 days ago.
