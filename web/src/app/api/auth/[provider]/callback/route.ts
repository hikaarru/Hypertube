import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/auth/crypto";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { env, secureCookies } from "@/lib/env";
import { clientIp, notFound, methodNotAllowed } from "@/lib/http";
import { exchangeCode, isProvider, PROVIDERS, type ProviderProfile } from "@/lib/oauth/providers";
import { rateLimit } from "@/lib/security/ratelimit";
import { safeFetch } from "@/lib/security/safe-fetch";
import { MAX_AVATAR_BYTES, saveAvatar } from "@/lib/upload";
import { freeUsername, isAdminUsername } from "@/lib/users";

function fail(code: string, provider: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/login?error=${code}`, env.appUrl), 303);
  res.cookies.set(`ht_oauth_${provider}`, "", { path: `/api/auth/${provider}`, maxAge: 0, httpOnly: true, secure: secureCookies });
  return res;
}

async function findOrCreateUser(provider: string, p: ProviderProfile): Promise<string> {
  const linked = await sql<{ user_id: string }[]>`
    SELECT user_id FROM oauth_accounts WHERE provider = ${provider} AND provider_uid = ${p.uid}`;
  if (linked[0]) return linked[0].user_id;
  if (!p.email) throw new Error("oauth_no_email");

  // Same verified email as an existing account: link it (providers only return verified emails here).
  const existing = await sql<{ id: string }[]>`SELECT id FROM users WHERE email = ${p.email}`;
  let userId = existing[0]?.id;
  if (!userId) {
    const username = await freeUsername(p.login);
    let avatar: string | null = null;
    if (p.avatarUrl) {
      avatar = await safeFetch(p.avatarUrl, MAX_AVATAR_BYTES)
        .then((r) => saveAvatar(r.body))
        .catch(() => null);
    }
    const rows = await sql<{ id: string }[]>`
      INSERT INTO users (email, username, first_name, last_name, avatar_path, is_admin)
      VALUES (${p.email}, ${username}, ${p.firstName.slice(0, 50)}, ${p.lastName.slice(0, 50)}, ${avatar}, ${isAdminUsername(username)})
      RETURNING id`;
    userId = rows[0]!.id;
  }
  await sql`INSERT INTO oauth_accounts (provider, provider_uid, user_id) VALUES (${provider}, ${p.uid}, ${userId})
            ON CONFLICT DO NOTHING`;
  return userId;
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return notFound();
  if (!(await rateLimit(`oauth:${clientIp(req)}`, 30, 600))) return fail("too_many", provider);

  const url = new URL(req.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const cookie = req.headers.get("cookie") ?? "";
  const m = new RegExp(`(?:^|;\\s*)ht_oauth_${provider}=([^;]+)`).exec(cookie);
  const [savedState, verifier] = (m ? decodeURIComponent(m[1]!) : "").split(".");
  if (!code || code.length > 2048 || !savedState || !verifier || !safeEqual(state, savedState)) {
    return fail("oauth_failed", provider);
  }

  try {
    const token = await exchangeCode(provider, code, verifier);
    const profile = await PROVIDERS[provider].fetchProfile(token);
    const userId = await findOrCreateUser(provider, profile);
    const res = NextResponse.redirect(new URL("/library", env.appUrl), 303);
    res.cookies.set(`ht_oauth_${provider}`, "", { path: `/api/auth/${provider}`, maxAge: 0, httpOnly: true, secure: secureCookies });
    setSessionCookie(res, await createSession(userId));
    return res;
  } catch (e) {
    const msg = (e as Error).message;
    console.info(`[oauth] ${provider} sign-in failed: ${msg}`);
    return fail(msg === "oauth_no_email" ? "oauth_no_email" : "oauth_failed", provider);
  }
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
