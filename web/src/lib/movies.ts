import "server-only";
import { sql } from "./db";
import { likeEscape } from "./catalog";

export type MovieCardData = {
  id: string;
  title: string;
  year: number | null;
  rating: number | null;
  poster_url: string | null;
  genres: string[];
  source: string;
  watched: boolean;
};

export type LibraryQuery = {
  q: string;
  genre: string;
  yearFrom?: number;
  yearTo?: number;
  ratingMin?: number;
  sort?: "name" | "year" | "rating" | "popularity";
  order?: "asc" | "desc";
  cursor: number;
};

export const PAGE_SIZE = 24;

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function libraryPage(userId: string, p: LibraryQuery): Promise<{ items: MovieCardData[]; next: number | null }> {
  // Searching sorts by name by default (subject); browsing sorts by popularity.
  const sort = p.sort ?? (p.q ? "name" : "popularity");
  const order = p.order ?? (sort === "name" ? "asc" : "desc");
  const dir = order === "asc" ? sql`ASC` : sql`DESC`;
  const orderBy =
    sort === "name" ? sql`lower(m.title) ${dir}, m.id` :
    sort === "year" ? sql`m.year ${dir} NULLS LAST, lower(m.title), m.id` :
    sort === "rating" ? sql`m.rating ${dir} NULLS LAST, lower(m.title), m.id` :
    sql`m.popularity ${dir}, lower(m.title), m.id`;

  const words = p.q.split(/\s+/).filter(Boolean).slice(0, 8);
  const search = words.length
    ? words.reduce((acc, w) => sql`${acc} AND m.title ILIKE ${"%" + likeEscape(w) + "%"}`, sql`TRUE`)
    : sql`TRUE`;

  const rows = await sql<(MovieCardData & { rating: string | null })[]>`
    SELECT m.id, m.title, m.year, m.rating, m.poster_url, m.genres, m.source,
           (w.user_id IS NOT NULL) AS watched
    FROM movies m
    LEFT JOIN watches w ON w.movie_id = m.id AND w.user_id = ${userId}
    WHERE NOT m.hidden AND ${search}
      ${p.genre ? sql`AND ${p.genre} = ANY(m.genres)` : sql``}
      ${p.yearFrom !== undefined ? sql`AND m.year >= ${p.yearFrom}` : sql``}
      ${p.yearTo !== undefined ? sql`AND m.year <= ${p.yearTo}` : sql``}
      ${p.ratingMin !== undefined ? sql`AND m.rating >= ${p.ratingMin}` : sql``}
    ORDER BY ${orderBy}
    LIMIT ${PAGE_SIZE + 1} OFFSET ${p.cursor}`;
  const items = rows.slice(0, PAGE_SIZE).map((r) => ({ ...r, rating: num(r.rating) }));
  return { items, next: rows.length > PAGE_SIZE ? p.cursor + PAGE_SIZE : null };
}

export async function topMovies(limit = 50): Promise<{ id: string; name: string; year: number | null; rating: number | null; cover: string | null }[]> {
  const rows = await sql<{ id: string; title: string; year: number | null; rating: string | null; poster_url: string | null }[]>`
    SELECT id, title, year, rating, poster_url FROM movies WHERE NOT hidden
    ORDER BY popularity DESC, lower(title) LIMIT ${limit}`;
  return rows.map((r) => ({ id: r.id, name: r.title, year: r.year, rating: num(r.rating), cover: r.poster_url }));
}

export type MovieRow = {
  id: string;
  source: "archive" | "pdt" | "manual";
  source_ref: string;
  title: string;
  year: number | null;
  imdb_id: string | null;
  rating: number | null;
  runtime_min: number | null;
  summary: string | null;
  genres: string[];
  poster_url: string | null;
  original_language: string | null;
  torrent_url: string | null;
  archive_ref: string | null;
  prefer_file: string | null;
  license_url: string | null;
  hidden: boolean;
};

export async function getMovie(id: string): Promise<MovieRow | null> {
  const rows = await sql<(MovieRow & { rating: string | null })[]>`
    SELECT id, source, source_ref, title, year, imdb_id, rating, runtime_min, summary, genres, poster_url,
           original_language, torrent_url, archive_ref, prefer_file, license_url, hidden
    FROM movies WHERE id = ${id}`;
  const r = rows[0];
  return r ? { ...r, rating: num(r.rating) } : null;
}

export async function getPeople(id: string): Promise<Record<"director" | "producer" | "writer" | "cast", string[]>> {
  const rows = await sql<{ role: "director" | "producer" | "writer" | "cast"; name: string }[]>`
    SELECT role, name FROM movie_people WHERE movie_id = ${id} ORDER BY role, ord`;
  const out = { director: [] as string[], producer: [] as string[], writer: [] as string[], cast: [] as string[] };
  for (const r of rows) out[r.role].push(r.name);
  return out;
}

export async function movieExtras(id: string): Promise<{ subtitles: string[]; comments: number; watchedBy: boolean }> {
  const [subs, count] = await Promise.all([
    sql<{ lang: string }[]>`SELECT lang FROM subtitles WHERE movie_id = ${id} ORDER BY lang`,
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM comments WHERE movie_id = ${id}`,
  ]);
  return { subtitles: subs.map((s) => s.lang), comments: count[0]?.n ?? 0, watchedBy: false };
}

export async function markWatched(userId: string, movieId: string): Promise<void> {
  await sql`INSERT INTO watches (user_id, movie_id) VALUES (${userId}, ${movieId})
            ON CONFLICT (user_id, movie_id) DO UPDATE SET watched_at = now()`;
  await sql`UPDATE downloads SET last_watched_at = now() WHERE movie_id = ${movieId}`;
}

export async function genresInUse(): Promise<string[]> {
  const rows = await sql<{ g: string }[]>`SELECT DISTINCT unnest(genres) AS g FROM movies WHERE NOT hidden ORDER BY 1`;
  return rows.map((r) => r.g);
}
