import { NextResponse } from "next/server";
import { burnPasswordTime, verifyPassword } from "@/lib/auth/password";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { apiError, badBody, clientIp, invalid, readBody, tooMany, methodNotAllowed } from "@/lib/http";
import { rateLimit } from "@/lib/security/ratelimit";
import { loginSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { username, password } = parsed.data;

  const ip = clientIp(req);
  const allowed = (await rateLimit(`login:${ip}`, 30, 900)) && (await rateLimit(`login-user:${username.toLowerCase()}`, 10, 900));
  if (!allowed) return tooMany();

  const rows = await sql<{ id: string; password_hash: string | null }[]>`
    SELECT id, password_hash FROM users WHERE username = ${username}`;
  const user = rows[0];
  if (!user) {
    await burnPasswordTime(password);
    return apiError(401, "invalid_credentials", "Wrong username or password");
  }
  if (!(await verifyPassword(user.password_hash, password))) {
    return apiError(401, "invalid_credentials", "Wrong username or password");
  }
  const res = NextResponse.json({ id: user.id });
  setSessionCookie(res, await createSession(user.id));
  return res;
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
