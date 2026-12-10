import { getViewer } from "@/lib/auth/session";
import { createComment, latestComments } from "@/lib/comments";
import { apiError, badBody, invalid, json, readBody, tooMany, unauthorized, methodNotAllowed } from "@/lib/http";
import { getMovie } from "@/lib/movies";
import { rateLimit } from "@/lib/security/ratelimit";
import { commentCreateSchema } from "@/lib/validation";

/** GET /api/comments: latest comments (author username, date, content, id). */
export async function GET(req: Request) {
  if (!(await getViewer(req))) return unauthorized();
  return json(await latestComments(50));
}

/** POST /api/comments: { comment, movie_id }. */
export async function POST(req: Request) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  if (!(await rateLimit(`comment:${user.id}`, 20, 600))) return tooMany();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = commentCreateSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const movie = await getMovie(parsed.data.movie_id);
  if (!movie || movie.hidden) return apiError(422, "validation_failed", "Unknown movie", { movie_id: "Unknown movie" });
  const c = await createComment(user.id, movie.id, parsed.data.comment);
  return json(c, 201, { Location: `/api/comments/${c.id}` });
}

const notAllowed = methodNotAllowed(["GET", "POST"]);
export { notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
