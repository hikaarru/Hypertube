import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth/password";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { apiError, badBody, clientIp, invalid, readBody, tooMany, methodNotAllowed } from "@/lib/http";
import { cookies } from "next/headers";
import { isLang } from "@/lib/i18n/languages";
import { LANG_COOKIE } from "@/lib/i18n/server";
import { rateLimit } from "@/lib/security/ratelimit";
import { isAdminUsername, isTaken } from "@/lib/users";
import { registerSchema } from "@/lib/validation";

export async function POST(req: Request) {
  if (!(await rateLimit(`register:${clientIp(req)}`, 10, 3600))) return tooMany();
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;

  const fields: Record<string, string> = {};
  if (await isTaken("username", d.username)) fields.username = "This username is already taken";
  if (await isTaken("email", d.email)) fields.email = "This email is already registered";
  if (Object.keys(fields).length) return apiError(409, "conflict", "Already registered", fields);

  const jarLang = (await cookies()).get(LANG_COOKIE)?.value;
  const hash = await hashPassword(d.password);
  const rows = await sql<{ id: string }[]>`
    INSERT INTO users (email, username, first_name, last_name, password_hash, language, is_admin)
    VALUES (${d.email}, ${d.username}, ${d.first_name}, ${d.last_name}, ${hash},
            ${isLang(jarLang) ? jarLang : "en"}, ${isAdminUsername(d.username)})
    ON CONFLICT DO NOTHING RETURNING id`;
  if (!rows[0]) return apiError(409, "conflict", "Already registered");

  const res = NextResponse.json({ id: rows[0].id, username: d.username }, { status: 201, headers: { Location: `/api/users/${rows[0].id}` } });
  setSessionCookie(res, await createSession(rows[0].id));
  return res;
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
