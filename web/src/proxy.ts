import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PAGES = ["/library", "/movies", "/users", "/settings"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function buildCsp(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://archive.org https://*.archive.org https://image.tmdb.org",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** CSRF: a cookie-authenticated state change must come from our own origin. */
function sameOrigin(req: NextRequest): boolean {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const site = req.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/")) {
    const bearer = /^Bearer\s/i.test(req.headers.get("authorization") ?? "");
    // CSRF: cookie-authenticated changes must prove they come from our pages, and any change
    // announced by a browser as coming from another site (Origin header) is refused, which also
    // blocks login CSRF. Bearer API clients and plain tools such as curl (no cookie) are unaffected.
    const usesCookie = req.cookies.has("ht_session") && !bearer;
    const foreignOrigin = req.headers.has("origin") && !sameOrigin(req);
    const exempt = bearer || pathname === "/api/oauth/token";
    if (!SAFE_METHODS.has(req.method) && !exempt && (foreignOrigin || (usesCookie && !sameOrigin(req)))) {
      return NextResponse.json({ error: { code: "csrf", message: "Cross-site request refused" } }, { status: 403 });
    }
    return NextResponse.next();
  }

  if (PROTECTED_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !req.cookies.has("ht_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|avatars/).*)"],
};
