import { getViewer } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { json, unauthorized, methodNotAllowed } from "@/lib/http";

/** GET /api/users: list of users with id and username. */
export async function GET(req: Request) {
  if (!(await getViewer(req))) return unauthorized();
  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 500);
  const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
  const rows = await sql<{ id: string; username: string }[]>`
    SELECT id, username FROM users ORDER BY lower(username) LIMIT ${limit} OFFSET ${offset}`;
  return json(rows);
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
