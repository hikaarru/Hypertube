import { getViewer } from "@/lib/auth/session";
import { createComment, movieComments } from "@/lib/comments";
import { badBody, invalid, isUuid, json, notFound, readBody, tooMany, unauthorized, methodNotAllowed } from "@/lib/http";
import { getMovie } from "@/lib/movies";
import { rateLimit } from "@/lib/security/ratelimit";
import { commentBody } from "@/lib/validation";
import { z } from "zod";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  if (!(await getViewer(req))) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await getMovie(id))) return notFound();
  return json(await movieComments(id));
}

/** POST /api/movies/:id/comments: { comment }. Author and date are filled by the server. */
export async function POST(req: Request, ctx: Ctx) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const movie = await getMovie(id);
  if (!movie || movie.hidden) return notFound();
  if (!(await rateLimit(`comment:${user.id}`, 20, 600))) return tooMany();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = z.object({ comment: commentBody }).safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const c = await createComment(user.id, id, parsed.data.comment);
  return json(c, 201, { Location: `/api/comments/${c.id}` });
}

const notAllowed = methodNotAllowed(["GET", "POST"]);
export { notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
