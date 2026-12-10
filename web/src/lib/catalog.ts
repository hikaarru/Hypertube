import "server-only";
import { sql } from "./db";
import { env } from "./env";
import { archiveCover, archiveDetails, archiveSearch, pickVideoFile, type ArchiveItem } from "./sources/archive";
import { normalizeTitle, pdtCatalog } from "./sources/pdt";
import { tmdbLookup } from "./sources/tmdb";

const log = (msg: string) => console.info(`[catalog] ${msg}`);

export async function upsertArchive(items: ArchiveItem[]): Promise<void> {
  for (const it of items) {
    await sql`
      INSERT INTO movies (source, source_ref, title, year, popularity, genres, poster_url, license_url, archive_ref, torrent_url)
      VALUES ('archive', ${it.identifier}, ${it.title}, ${it.year}, ${it.downloads}, ${it.genres}, ${archiveCover(it.identifier)},
              ${it.licenseUrl}, ${it.identifier}, NULL)
      ON CONFLICT (source, source_ref) DO UPDATE SET
        popularity = EXCLUDED.popularity,
        license_url = EXCLUDED.license_url,
        genres = CASE WHEN cardinality(movies.genres) = 0 THEN EXCLUDED.genres ELSE movies.genres END,
        updated_at = now()`;
  }
}

async function stateAge(key: string): Promise<number> {
  const rows = await sql<{ age: number }[]>`SELECT EXTRACT(EPOCH FROM now() - updated_at)::float AS age FROM app_state WHERE key = ${key}`;
  return rows[0]?.age ?? Infinity;
}

async function touchState(key: string): Promise<void> {
  await sql`INSERT INTO app_state (key, value) VALUES (${key}, '{}'::jsonb)
            ON CONFLICT (key) DO UPDATE SET updated_at = now()`;
}

/** Popular list (no search): top archive.org films by downloads. */
export async function refreshPopular(force = false): Promise<void> {
  if (!force && (await stateAge("popular")) < 86400) return;
  const pages = await Promise.all([1, 2, 3].map((page) => archiveSearch({ rows: 100, page }).catch(() => [])));
  const items = pages.flat();
  if (items.length) {
    await upsertArchive(items);
    await touchState("popular");
    log(`popular list refreshed (${items.length} archive.org films)`);
  }
}

/** Mirror the PDT catalog (no search API on that site). New titles stay hidden until matched. */
export async function refreshPdt(force = false): Promise<void> {
  if (!force && (await stateAge("pdt")) < 86400) return;
  const items = await pdtCatalog();
  for (const it of items) {
    await sql`
      INSERT INTO movies (source, source_ref, title, genres, hidden)
      VALUES ('pdt', ${it.movieId}, ${it.title}, ${it.genres}, true)
      ON CONFLICT (source, source_ref) DO UPDATE SET genres = EXCLUDED.genres, updated_at = now()`;
  }
  if (items.length) {
    await touchState("pdt");
    log(`publicdomaintorrents catalog mirrored (${items.length} titles)`);
  }
}

/**
 * Pair a PDT title with the same film on archive.org (legal filter applied there too).
 * The archive.org torrent is the fallback swarm when PDT has no peers; unmatched titles stay hidden.
 */
export async function matchPdt(limit: number): Promise<number> {
  const rows = await sql<{ id: string; title: string }[]>`
    SELECT id, title FROM movies WHERE source = 'pdt' AND match_checked_at IS NULL ORDER BY title LIMIT ${limit}`;
  let matched = 0;
  for (const row of rows) if (await matchOne(row.id, row.title)) matched++;
  return matched;
}

/** Live search on both sources, stored in the local catalog. Bounded to keep the UI responsive. */
export async function searchSources(q: string): Promise<void> {
  const archive = archiveSearch({ query: q, rows: 100 }).then(upsertArchive).catch(() => {});
  const pending = await sql<{ id: string; title: string }[]>`
    SELECT id, title FROM movies WHERE source = 'pdt' AND match_checked_at IS NULL
      AND title ILIKE ${"%" + likeEscape(q) + "%"} ORDER BY title LIMIT 8`;
  const pdt = Promise.all(pending.map((p) => matchOne(p.id, p.title)));
  await Promise.race([Promise.all([archive, pdt]), new Promise((r) => setTimeout(r, 6000))]);
}

async function matchOne(id: string, title: string): Promise<boolean> {
  const found = await archiveSearch({ query: title, rows: 10 }).catch(() => null);
  if (!found) return false; // archive.org hiccup: retry later
  const want = normalizeTitle(title);
  const best = found.find((f) => normalizeTitle(f.title) === want);
  if (best) {
    await sql`UPDATE movies SET archive_ref = ${best.identifier}, year = COALESCE(year, ${best.year}),
                popularity = ${best.downloads}, license_url = ${best.licenseUrl},
                poster_url = COALESCE(poster_url, ${archiveCover(best.identifier)}),
                hidden = false, match_checked_at = now(), updated_at = now()
              WHERE id = ${id}`;
  } else {
    await sql`UPDATE movies SET match_checked_at = now(), hidden = true WHERE id = ${id}`;
  }
  return Boolean(best);
}

export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** TMDb enrichment (rating, cast, poster…). Best effort, cached in the movies row. */
export async function enrichMovie(id: string): Promise<void> {
  const rows = await sql<{ title: string; year: number | null; tmdb_checked_at: Date | null }[]>`
    SELECT title, year, tmdb_checked_at FROM movies WHERE id = ${id}`;
  const m = rows[0];
  if (!m || m.tmdb_checked_at || !env.tmdbKey) return;
  const t = await tmdbLookup(m.title, m.year).catch(() => null);
  await sql.begin(async (tx) => {
    if (t) {
      await tx`UPDATE movies SET tmdb_id = ${t.tmdbId}, imdb_id = ${t.imdbId}, rating = ${t.rating},
                 runtime_min = COALESCE(${t.runtimeMin}, runtime_min), summary = COALESCE(${t.summary}, summary),
                 genres = CASE WHEN cardinality(${t.genres}::text[]) > 0 THEN ${t.genres}::text[] ELSE genres END,
                 poster_url = COALESCE(${t.posterUrl}, poster_url), original_language = ${t.originalLanguage},
                 year = COALESCE(year, ${t.year}), tmdb_checked_at = now(), updated_at = now()
               WHERE id = ${id}`;
      await tx`DELETE FROM movie_people WHERE movie_id = ${id}`;
      const counters: Record<string, number> = {};
      for (const p of t.people) {
        const ord = (counters[p.role] = (counters[p.role] ?? 0) + 1);
        await tx`INSERT INTO movie_people (movie_id, role, ord, name) VALUES (${id}, ${p.role}, ${ord}, ${p.name.slice(0, 200)})`;
      }
    } else {
      await tx`UPDATE movies SET tmdb_checked_at = now() WHERE id = ${id}`;
    }
  });
}

/** archive.org item details (summary, runtime, which file to stream). */
export async function ensureArchiveDetails(id: string): Promise<void> {
  const rows = await sql<{ archive_ref: string | null; prefer_file: string | null }[]>`
    SELECT archive_ref, prefer_file FROM movies WHERE id = ${id}`;
  const m = rows[0];
  if (!m?.archive_ref || m.prefer_file) return;
  const d = await archiveDetails(m.archive_ref).catch(() => null);
  if (!d) return;
  const file = pickVideoFile(d.files, env.videoQuality);
  await sql`UPDATE movies SET summary = COALESCE(summary, ${d.summary}), runtime_min = COALESCE(runtime_min, ${d.runtimeMin}),
              prefer_file = ${file}, updated_at = now() WHERE id = ${id}`;
  if (d.director) {
    await sql`INSERT INTO movie_people (movie_id, role, ord, name) VALUES (${id}, 'director', 1, ${d.director})
              ON CONFLICT DO NOTHING`;
  }
}

let enrichQueue: Promise<void> = Promise.resolve();
/** Queue TMDb enrichment for library items, one at a time (TMDb rate limits). */
export function queueEnrich(ids: string[]): void {
  if (!env.tmdbKey || !ids.length) return;
  enrichQueue = enrichQueue.then(async () => {
    for (const id of ids) await enrichMovie(id).catch(() => {});
  });
}

let started = false;
/** Background jobs: refresh the popular list and PDT mirror daily, pair PDT titles gradually. */
export function startCatalogJobs(): void {
  if (started || env.catalogDisabled) return;
  started = true;
  const tick = async () => {
    try {
      await refreshPopular();
      await refreshPdt();
      const n = await matchPdt(40);
      if (n) log(`paired ${n} publicdomaintorrents titles with archive.org`);
    } catch (e) {
      console.info(`[catalog] refresh postponed: ${(e as Error).message}`);
    }
  };
  setTimeout(tick, 2000);
  setInterval(tick, 5 * 60 * 1000).unref();
}
