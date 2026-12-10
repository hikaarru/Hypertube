import { getViewer } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { noContent, notFound, unauthorized, methodNotAllowed } from "@/lib/http";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  const rows = await sql`DELETE FROM api_clients WHERE client_id = ${id} AND user_id = ${user.id} RETURNING 1`;
  return rows.length ? noContent() : notFound();
}

const notAllowed = methodNotAllowed(["DELETE"]);
export { notAllowed as GET, notAllowed as POST, notAllowed as PUT, notAllowed as PATCH };
