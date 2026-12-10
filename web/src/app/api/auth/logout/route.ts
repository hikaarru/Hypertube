import { methodNotAllowed } from "@/lib/http";
import { NextResponse } from "next/server";
import { clearSessionCookie, destroySession, SESSION_COOKIE } from "@/lib/auth/session";
import { env } from "@/lib/env";

/** One-click logout: a plain form POST from the header, then back to the login page. */
export async function POST(req: Request) {
  const cookie = req.headers.get("cookie") ?? "";
  const m = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookie);
  if (m) await destroySession(decodeURIComponent(m[1]!));
  const wantsJson = (req.headers.get("accept") ?? "").includes("application/json");
  const res = wantsJson ? new NextResponse(null, { status: 204 }) : NextResponse.redirect(new URL("/login", env.appUrl), 303);
  clearSessionCookie(res);
  return res;
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
