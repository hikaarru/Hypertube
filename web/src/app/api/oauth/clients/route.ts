import { randomToken } from "@/lib/auth/crypto";
import { hashPassword } from "@/lib/auth/password";
import { getViewer } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { apiError, badBody, invalid, json, readBody, unauthorized, methodNotAllowed } from "@/lib/http";
import { apiClientSchema } from "@/lib/validation";

/** A user's own OAuth2 clients (managed from the settings page with the session cookie). */
export async function GET(req: Request) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const rows = await sql<{ client_id: string; name: string; created_at: Date }[]>`
    SELECT client_id, name, created_at FROM api_clients WHERE user_id = ${user.id} ORDER BY created_at`;
  return json(rows.map((r) => ({ client_id: r.client_id, name: r.name, created_at: r.created_at.toISOString() })));
}

export async function POST(req: Request) {
  const user = await getViewer(req);
  if (!user) return unauthorized();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = apiClientSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const count = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM api_clients WHERE user_id = ${user.id}`;
  if ((count[0]?.n ?? 0) >= 10) return apiError(422, "limit_reached", "10 clients max");

  const clientId = `ht_${randomToken(12)}`;
  const secret = randomToken(32);
  await sql`INSERT INTO api_clients (client_id, secret_hash, user_id, name)
            VALUES (${clientId}, ${await hashPassword(secret)}, ${user.id}, ${parsed.data.name})`;
  return json({ client_id: clientId, client_secret: secret, name: parsed.data.name }, 201, { Location: `/api/oauth/clients/${clientId}` });
}

const notAllowed = methodNotAllowed(["GET", "POST"]);
export { notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
