import { sha256 } from "@/lib/auth/crypto";
import { hashPassword } from "@/lib/auth/password";
import { sql } from "@/lib/db";
import { apiError, badBody, clientIp, invalid, noContent, readBody, tooMany, methodNotAllowed } from "@/lib/http";
import { rateLimit } from "@/lib/security/ratelimit";
import { resetSchema } from "@/lib/validation";

export async function POST(req: Request) {
  if (!(await rateLimit(`reset:${clientIp(req)}`, 20, 3600))) return tooMany();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);

  const hash = await hashPassword(parsed.data.password);
  // Single use: the UPDATE ... RETURNING consumes the link atomically.
  const rows = await sql<{ user_id: string }[]>`
    UPDATE password_resets SET used_at = now()
    WHERE token_hash = ${sha256(parsed.data.token)} AND used_at IS NULL AND expires_at > now()
    RETURNING user_id`;
  const userId = rows[0]?.user_id;
  if (!userId) return apiError(422, "invalid_token", "This link is invalid or expired", { token: "Invalid or expired link" });

  await sql`UPDATE users SET password_hash = ${hash}, updated_at = now() WHERE id = ${userId}`;
  await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
  await sql`DELETE FROM password_resets WHERE user_id = ${userId} AND used_at IS NULL`;
  return noContent();
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
