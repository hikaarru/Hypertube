import { getViewer } from "@/lib/auth/session";
import { isUuid, noContent, notFound, unauthorized, methodNotAllowed } from "@/lib/http";
import { getMovie, markWatched } from "@/lib/movies";

/** PUT /api/movies/:id/watched: mark as watched (also resets the 30-day deletion clock). */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await getMovie(id))) return notFound();
  await markWatched(user.id, id);
  return noContent();
}

const notAllowed = methodNotAllowed(["PUT"]);
export { notAllowed as GET, notAllowed as POST, notAllowed as PATCH, notAllowed as DELETE };
