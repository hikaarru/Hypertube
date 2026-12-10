import "server-only";
import { env } from "../env";
import { normalizeGenres } from "./genres";

export type TmdbMovie = {
  tmdbId: number;
  imdbId: string | null;
  rating: number | null;
  runtimeMin: number | null;
  summary: string | null;
  genres: string[];
  posterUrl: string | null;
  originalLanguage: string | null;
  year: number | null;
  people: { role: "director" | "producer" | "writer" | "cast"; name: string }[];
};

async function tmdb(path: string, params: Record<string, string>): Promise<Record<string, unknown> | null> {
  if (!env.tmdbKey) return null;
  const qs = new URLSearchParams(params);
  // Accept both a v3 API key and a v4 read access token.
  const isBearer = env.tmdbKey.length > 40;
  if (!isBearer) qs.set("api_key", env.tmdbKey);
  const res = await fetch(`https://api.themoviedb.org/3${path}?${qs}`, {
    headers: isBearer ? { Authorization: `Bearer ${env.tmdbKey}`, Accept: "application/json" } : { Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

export async function tmdbLookup(title: string, year: number | null): Promise<TmdbMovie | null> {
  const clean = title.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!clean) return null;
  const search = await tmdb("/search/movie", { query: clean, include_adult: "false", ...(year ? { year: String(year) } : {}) });
  const results = (search?.results as Record<string, unknown>[] | undefined) ?? [];
  const hit = results[0];
  if (!hit || typeof hit.id !== "number") return null;
  const d = await tmdb(`/movie/${hit.id}`, { append_to_response: "credits" });
  if (!d) return null;
  const credits = (d.credits ?? {}) as { cast?: { name: string }[]; crew?: { name: string; job: string }[] };
  const crew = credits.crew ?? [];
  const people: TmdbMovie["people"] = [
    ...crew.filter((c) => c.job === "Director").slice(0, 3).map((c) => ({ role: "director" as const, name: c.name })),
    ...crew.filter((c) => c.job === "Producer").slice(0, 3).map((c) => ({ role: "producer" as const, name: c.name })),
    ...crew.filter((c) => c.job === "Screenplay" || c.job === "Writer").slice(0, 3).map((c) => ({ role: "writer" as const, name: c.name })),
    ...(credits.cast ?? []).slice(0, 8).map((c) => ({ role: "cast" as const, name: c.name })),
  ];
  const vote = Number(d.vote_average);
  const genres = ((d.genres as { name: string }[] | undefined) ?? []).map((g) => g.name);
  const release = String(d.release_date ?? "");
  return {
    tmdbId: hit.id,
    imdbId: typeof d.imdb_id === "string" && /^tt\d+$/.test(d.imdb_id) ? d.imdb_id : null,
    rating: Number(d.vote_count) > 0 && Number.isFinite(vote) ? Math.round(vote * 10) / 10 : null,
    runtimeMin: Number(d.runtime) > 0 ? Number(d.runtime) : null,
    summary: typeof d.overview === "string" && d.overview ? d.overview : null,
    genres: normalizeGenres(genres),
    posterUrl: typeof d.poster_path === "string" ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : null,
    originalLanguage: typeof d.original_language === "string" ? d.original_language : null,
    year: /^\d{4}/.test(release) ? Number(release.slice(0, 4)) : null,
    people,
  };
}
