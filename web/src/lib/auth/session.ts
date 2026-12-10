import "server-only";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { cache } from "react";
import { sql } from "../db";
import { secureCookies } from "../env";
import { randomToken, sha256 } from "./crypto";

export const SESSION_COOKIE = "ht_session";
const SESSION_DAYS = 30;

export type User = {
  id: string;
  email: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_path: string | null;
  language: string;
  is_admin: boolean;
  has_password: boolean;
};

const USER_COLUMNS = sql`u.id, u.email, u.username, u.first_name, u.last_name, u.avatar_path, u.language, u.is_admin,
  (u.password_hash IS NOT NULL) AS has_password`;

export async function createSession(userId: string): Promise<string> {
  const token = randomToken();
  await sql`INSERT INTO sessions (id_hash, user_id, expires_at)
            VALUES (${sha256(token)}, ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return token;
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies,
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/", maxAge: 0 });
}

export async function destroySession(token: string): Promise<void> {
  await sql`DELETE FROM sessions WHERE id_hash = ${sha256(token)}`;
}

export async function userFromSessionToken(token: string | undefined): Promise<User | null> {
  if (!token || token.length > 100) return null;
  const rows = await sql<User[]>`
    SELECT ${USER_COLUMNS} FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id_hash = ${sha256(token)} AND s.expires_at > now()`;
  return rows[0] ?? null;
}

export async function userFromBearer(token: string): Promise<User | null> {
  if (!token || token.length > 100) return null;
  const rows = await sql<User[]>`
    SELECT ${USER_COLUMNS} FROM api_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ${sha256(token)} AND t.expires_at > now()`;
  return rows[0] ?? null;
}

/** Current user for server components (cookie session), memoised per request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  return userFromSessionToken(jar.get(SESSION_COOKIE)?.value);
});

function cookieToken(req: Request): string | undefined {
  const cookie = req.headers.get("cookie") ?? "";
  const m = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookie);
  return m ? decodeURIComponent(m[1]!) : undefined;
}

/** After a password change: sign out every session except the one making the request. */
export async function revokeOtherSessions(userId: string, req: Request): Promise<void> {
  const token = cookieToken(req);
  const keep = token ? sha256(token) : Buffer.alloc(0);
  await sql`DELETE FROM sessions WHERE user_id = ${userId} AND id_hash <> ${keep}`;
}

/** Current user for API routes: Bearer token (OAuth2 client) or the browser session cookie. */
export async function getViewer(req: Request): Promise<User | null> {
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+([A-Za-z0-9_-]+)$/.exec(auth.trim());
    return m ? userFromBearer(m[1]!) : null;
  }
  return userFromSessionToken(cookieToken(req));
}
