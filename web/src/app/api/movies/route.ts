import { z } from "zod";
import { getViewer } from "@/lib/auth/session";
import { upsertArchive } from "@/lib/catalog";
import { sql } from "@/lib/db";
import { apiError, badBody, forbidden, invalid, json, readBody, unauthorized, methodNotAllowed } from "@/lib/http";
import { topMovies } from "@/lib/movies";
import { archiveSearch, isArchiveId } from "@/lib/sources/archive";

/** GET /api/movies: public "front page": the top movies with their id and name. */
export async function GET() {
  return json(await topMovies(50));
}

const addSchema = z.object({ archive_id: z.string().refine(isArchiveId, "Invalid archive.org identifier") }).strict();

/** POST /api/movies (bonus, admin): add an archive.org film. It must pass the same legal filter. */
export async function POST(req: Request) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  if (!user.is_admin) return forbidden();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = addSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const id = parsed.data.archive_id;
  const found = (await archiveSearch({ rows: 1, identifier: id }).catch(() => []))[0];
  if (!found) return apiError(422, "not_legal_or_missing", "Not found on archive.org or not in the legal catalog", { archive_id: "Not available" });
  await upsertArchive([found]);
  const rows = await sql<{ id: string }[]>`
    UPDATE movies SET hidden = false WHERE source = 'archive' AND source_ref = ${id} RETURNING id`;
  return json({ id: rows[0]!.id, name: found.title }, 201, { Location: `/api/movies/${rows[0]!.id}` });
}

const notAllowed = methodNotAllowed(["GET", "POST"]);
export { notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
