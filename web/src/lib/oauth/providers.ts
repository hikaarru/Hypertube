import "server-only";
import { env } from "../env";

export type ProviderId = "42" | "github" | "google";

export type ProviderProfile = {
  uid: string;
  email: string | null;
  login: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
};

type Provider = {
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  fetchProfile: (accessToken: string) => Promise<ProviderProfile>;
};

async function getJson(url: string, token: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "User-Agent": "Hypertube" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`profile_http_${res.status}`);
  return res.json();
}

function splitName(full: string | null | undefined, fallback: string): [string, string] {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [fallback, "-"];
  if (parts.length === 1) return [parts[0]!, "-"];
  return [parts[0]!, parts.slice(1).join(" ")];
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export const PROVIDERS: Record<ProviderId, Provider> = {
  "42": {
    authorizeUrl: "https://api.intra.42.fr/oauth/authorize",
    tokenUrl: "https://api.intra.42.fr/oauth/token",
    scope: "public",
    async fetchProfile(token) {
      const me = (await getJson("https://api.intra.42.fr/v2/me", token)) as Record<string, unknown>;
      const image = me.image as { link?: string } | undefined;
      return {
        uid: String(me.id),
        email: str(me.email),
        login: str(me.login) ?? "student",
        firstName: str(me.first_name) ?? str(me.login) ?? "Student",
        lastName: str(me.last_name) ?? "-",
        avatarUrl: str(image?.link),
      };
    },
  },
  github: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scope: "read:user user:email",
    async fetchProfile(token) {
      const me = (await getJson("https://api.github.com/user", token)) as Record<string, unknown>;
      const emails = (await getJson("https://api.github.com/user/emails", token)) as {
        email: string;
        primary: boolean;
        verified: boolean;
      }[];
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified) : undefined;
      const login = str(me.login) ?? "github";
      const [firstName, lastName] = splitName(str(me.name), login);
      return { uid: String(me.id), email: primary?.email ?? null, login, firstName, lastName, avatarUrl: str(me.avatar_url) };
    },
  },
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "openid email profile",
    async fetchProfile(token) {
      const me = (await getJson("https://openidconnect.googleapis.com/v1/userinfo", token)) as Record<string, unknown>;
      const email = me.email_verified === true ? str(me.email) : null;
      const login = (email ?? "google").split("@")[0]!;
      return {
        uid: String(me.sub),
        email,
        login,
        firstName: str(me.given_name) ?? login,
        lastName: str(me.family_name) ?? "-",
        avatarUrl: str(me.picture),
      };
    },
  },
};

export function isProvider(v: string): v is ProviderId {
  return v === "42" || v === "github" || v === "google";
}

export function providerConfigured(id: ProviderId): boolean {
  return Boolean(env.oauth[id].id && env.oauth[id].secret);
}

export function redirectUri(id: ProviderId): string {
  return `${env.appUrl}/api/auth/${id}/callback`;
}

export async function exchangeCode(id: ProviderId, code: string, verifier: string): Promise<string> {
  const p = PROVIDERS[id];
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(id),
    client_id: env.oauth[id].id,
    client_secret: env.oauth[id].secret,
    code_verifier: verifier,
  });
  const res = await fetch(p.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!res.ok || !data.access_token) throw new Error("token_exchange_failed");
  return data.access_token;
}
