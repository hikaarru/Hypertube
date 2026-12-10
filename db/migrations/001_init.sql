CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext NOT NULL UNIQUE,
  username      citext NOT NULL UNIQUE,
  first_name    text NOT NULL,
  last_name     text NOT NULL,
  password_hash text,
  avatar_path   text,
  language      text NOT NULL DEFAULT 'en',
  is_admin      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE oauth_accounts (
  provider     text NOT NULL,
  provider_uid text NOT NULL,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_uid)
);

CREATE TABLE sessions (
  id_hash    bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE password_resets (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

CREATE TABLE api_clients (
  client_id   text PRIMARY KEY,
  secret_hash text NOT NULL,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE api_tokens (
  token_hash bytea PRIMARY KEY,
  client_id  text NOT NULL REFERENCES api_clients(client_id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE movies (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source            text NOT NULL CHECK (source IN ('archive', 'pdt', 'manual')),
  source_ref        text NOT NULL,
  title             text NOT NULL,
  year              int,
  imdb_id           text,
  tmdb_id           int,
  tmdb_checked_at   timestamptz,
  rating            numeric(3,1),
  runtime_min       int,
  summary           text,
  genres            text[] NOT NULL DEFAULT '{}',
  poster_url        text,
  popularity        bigint NOT NULL DEFAULT 0,
  original_language text,
  torrent_url       text,
  archive_ref       text,
  prefer_file       text,
  license_url       text,
  match_checked_at  timestamptz,
  hidden            boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_ref)
);
CREATE INDEX movies_title_trgm ON movies USING gin (title gin_trgm_ops);
CREATE INDEX movies_title_lower ON movies (lower(title));
CREATE INDEX movies_popularity ON movies (popularity DESC);
CREATE INDEX movies_genres ON movies USING gin (genres);

CREATE TABLE movie_people (
  movie_id uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  role     text NOT NULL CHECK (role IN ('director', 'producer', 'writer', 'cast')),
  ord      int NOT NULL,
  name     text NOT NULL,
  PRIMARY KEY (movie_id, role, ord)
);

CREATE TABLE downloads (
  movie_id        uuid PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE,
  swarm           text,
  infohash        text,
  status          text NOT NULL DEFAULT 'downloading',
  file_name       text,
  file_size       bigint,
  progress        real NOT NULL DEFAULT 0,
  mode            text,
  duration        real,
  probe           jsonb,
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  last_watched_at timestamptz
);

CREATE TABLE subtitles (
  movie_id   uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  lang       text NOT NULL,
  source     text NOT NULL,
  path       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (movie_id, lang)
);

CREATE TABLE watches (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id   uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, movie_id)
);

CREATE TABLE comments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id   uuid NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_movie_idx ON comments (movie_id, created_at DESC);
CREATE INDEX comments_recent_idx ON comments (created_at DESC);

CREATE TABLE rate_limits (
  key          text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count        int NOT NULL
);

CREATE TABLE app_state (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
