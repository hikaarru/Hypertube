import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { randomToken } from "@/lib/auth/crypto";
import { env, secureCookies } from "@/lib/env";
import { notFound, methodNotAllowed } from "@/lib/http";
import { isProvider, PROVIDERS, providerConfigured, redirectUri } from "@/lib/oauth/providers";

/** Start of the OAuth authorization-code flow (state + PKCE kept in a short-lived httpOnly cookie). */
export async function GET(_req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return notFound();
  if (!providerConfigured(provider)) {
    return NextResponse.redirect(new URL("/login?error=oauth_unavailable", env.appUrl), 303);
  }
  const state = randomToken();
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const p = PROVIDERS[provider];
  const url = new URL(p.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: env.oauth[provider].id,
    redirect_uri: redirectUri(provider),
    response_type: "code",
    scope: p.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(`ht_oauth_${provider}`, `${state}.${verifier}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies,
    path: `/api/auth/${provider}`,
    maxAge: 600,
  });
  return res;
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
