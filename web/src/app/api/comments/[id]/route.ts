import { getViewer } from "@/lib/auth/session";
import { deleteComment, getComment, updateComment } from "@/lib/comments";
import { apiError, badBody, forbidden, invalid, isUuid, json, noContent, notFound, readBody, unauthorized, methodNotAllowed } from "@/lib/http";
import { commentPatchSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, ctx: Ctx) {
  const user = await getViewer(req);
  if (!user) return { error: unauthorized() } as const;
  const { id } = await ctx.params;
  const comment = isUuid(id) ? await getComment(id) : null;
  if (!comment) return { error: notFound() } as const;
  return { user, comment } as const;
}

/** GET /api/comments/:id: comment, author's username, id, date. */
export async function GET(req: Request, ctx: Ctx) {
  const r = await load(req, ctx);
  return "error" in r ? r.error : json(r.comment);
}

/** PATCH /api/comments/:id: { comment, username? }. Only the author (403 otherwise). */
export async function PATCH(req: Request, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  if (r.comment.author_id !== r.user.id) return forbidden();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = commentPatchSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  if (parsed.data.username !== undefined && parsed.data.username.toLowerCase() !== r.user.username.toLowerCase()) {
    return apiError(422, "validation_failed", "The author of a comment cannot be changed", { username: "Must be your own username" });
  }
  return json(await updateComment(r.comment.id, parsed.data.comment));
}

/** DELETE /api/comments/:id: only the author (403 otherwise). */
export async function DELETE(req: Request, ctx: Ctx) {
  const r = await load(req, ctx);
  if ("error" in r) return r.error;
  if (r.comment.author_id !== r.user.id) return forbidden();
  await deleteComment(r.comment.id);
  return noContent();
}

const notAllowed = methodNotAllowed(["GET", "PATCH", "DELETE"]);
export { notAllowed as POST, notAllowed as PUT };
