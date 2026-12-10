import { getViewer } from "@/lib/auth/session";
import { queueEnrich, refreshPopular, searchSources } from "@/lib/catalog";
import { invalid, json, unauthorized, methodNotAllowed } from "@/lib/http";
import { libraryPage } from "@/lib/movies";
import { librarySchema } from "@/lib/validation";

/** GET /api/library: search (both sources) or popular list, with filters, sort and cursor pagination. */
export async function GET(req: Request) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const params = Object.fromEntries(new URL(req.url).searchParams);
  for (const k of Object.keys(params)) if (params[k] === "") delete params[k];
  const parsed = librarySchema.safeParse(params);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;

  if (p.cursor === 0) {
    // First page: query the external sources (results are stored, next pages come from the store).
    if (p.q) await searchSources(p.q);
    else await refreshPopular().catch(() => {});
  }
  const page = await libraryPage(user.id, p);
  queueEnrich(page.items.map((i) => i.id));
  return json({ items: page.items, next_cursor: page.next });
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
