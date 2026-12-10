import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { secureCookies } from "@/lib/env";
import { apiError, badBody, readBody, methodNotAllowed } from "@/lib/http";
import { isLang } from "@/lib/i18n/languages";
import { LANG_COOKIE } from "@/lib/i18n/server";

/** Footer language switcher: saved on the account when logged in, in a cookie otherwise. */
export async function PUT(req: Request) {
  const body = await readBody(req);
  if (!body) return badBody();
  if (!isLang(body.language)) return apiError(422, "validation_failed", "Unsupported language", { language: "Unsupported language" });
  const user = await getViewer(req);
  if (user) await sql`UPDATE users SET language = ${body.language}, updated_at = now() WHERE id = ${user.id}`;
  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(LANG_COOKIE, body.language, { sameSite: "lax", secure: secureCookies, path: "/", maxAge: 365 * 86400 });
  return res;
}

const notAllowed = methodNotAllowed(["PUT"]);
export { notAllowed as GET, notAllowed as POST, notAllowed as PATCH, notAllowed as DELETE };
