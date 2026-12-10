import { getViewer } from "@/lib/auth/session";
import { enrichMovie, ensureArchiveDetails } from "@/lib/catalog";
import { sql } from "@/lib/db";
import { forbidden, isUuid, json, noContent, notFound, unauthorized, methodNotAllowed } from "@/lib/http";
import { getMovie, getPeople, movieExtras } from "@/lib/movies";
import { workerDelete } from "@/lib/worker";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/movies/:id: everything collected about the film. */
export async function GET(req: Request, ctx: Ctx) {
  if (!(await getViewer(req))) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  let movie = await getMovie(id);
  if (!movie || movie.hidden) return notFound();
  await Promise.all([enrichMovie(id).catch(() => {}), ensureArchiveDetails(id).catch(() => {})]);
  movie = (await getMovie(id))!;
  const [people, extras] = await Promise.all([getPeople(id), movieExtras(id)]);
  return json({
    id: movie.id,
    name: movie.title,
    imdb_rating: movie.rating,
    rating_source: movie.rating !== null ? "TMDb" : null,
    year: movie.year,
    length: movie.runtime_min,
    available_subtitles: extras.subtitles,
    comments_count: extras.comments,
    summary: movie.summary,
    genres: movie.genres,
    director: people.director,
    producer: people.producer,
    writer: people.writer,
    cast: people.cast,
    cover: movie.poster_url,
    imdb_id: movie.imdb_id,
    source: movie.source,
    license: movie.license_url,
    links: { self: `/api/movies/${id}`, comments: `/api/movies/${id}/comments` },
  });
}

/** DELETE /api/movies/:id (bonus, admin): remove a film and its downloaded files. */
export async function DELETE(req: Request, ctx: Ctx) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  if (!user.is_admin) return forbidden();
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await getMovie(id))) return notFound();
  await workerDelete(id).catch(() => {});
  await sql`DELETE FROM movies WHERE id = ${id}`;
  return noContent();
}

const notAllowed = methodNotAllowed(["GET", "DELETE"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH };
