import { getViewer } from "@/lib/auth/session";
import { ensureArchiveDetails } from "@/lib/catalog";
import { sql } from "@/lib/db";
import { apiError, isUuid, json, notFound, unauthorized, methodNotAllowed } from "@/lib/http";
import { getMovie } from "@/lib/movies";
import { archiveTorrentUrl } from "@/lib/sources/archive";
import { pdtTorrentUrl } from "@/lib/sources/pdt";
import { workerEnsure, type WorkerSource } from "@/lib/worker";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/movies/:id/play: start (or resume) the background download and return its state.
 * Idempotent: the player calls it repeatedly to follow buffering progress.
 */
export async function POST(req: Request, ctx: Ctx) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  let movie = await getMovie(id);
  if (!movie || movie.hidden) return notFound();

  if (!movie.prefer_file) {
    await ensureArchiveDetails(id).catch(() => {});
    movie = (await getMovie(id))!;
  }

  const sources: WorkerSource[] = [];
  if (movie.source === "pdt") {
    let url = movie.torrent_url;
    if (!url) {
      url = await pdtTorrentUrl(movie.source_ref).catch(() => null);
      if (url) await sql`UPDATE movies SET torrent_url = ${url} WHERE id = ${id}`;
    }
    if (url) sources.push({ kind: "pdt", torrentUrl: url });
  }
  if (movie.archive_ref) {
    sources.push({ kind: "archive", torrentUrl: archiveTorrentUrl(movie.archive_ref), preferFile: movie.prefer_file });
  }
  if (!sources.length) return apiError(409, "unavailable", "No torrent available for this film");

  // English subtitles always; the user's language too when it differs from the film's.
  const languages = ["en"];
  if (user.language !== "en" && user.language !== movie.original_language) languages.push(user.language);

  try {
    const status = await workerEnsure(id, { sources, languages, imdbId: movie.imdb_id });
    return json(status);
  } catch {
    return apiError(503, "worker_unavailable", "The streaming service is unavailable, try again shortly");
  }
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
