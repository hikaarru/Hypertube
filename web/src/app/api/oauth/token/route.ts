import { NextResponse } from "next/server";
import { randomToken, sha256 } from "@/lib/auth/crypto";
import { burnPasswordTime, verifyPassword } from "@/lib/auth/password";
import { sql } from "@/lib/db";
import { clientIp, readBody, methodNotAllowed } from "@/lib/http";
import { rateLimit } from "@/lib/security/ratelimit";

const TOKEN_TTL = 3600;

// RFC 6749 §5.2 error format.
function oauthError(status: number, error: string, description: string): NextResponse {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: { "Cache-Control": "no-store", ...(status === 401 ? { "WWW-Authenticate": 'Basic realm="hypertube"' } : {}) } },
  );
}

/**
 * OAuth2 client_credentials grant: client id + secret -> Bearer access token.
 * Every client belongs to a user, so the token acts as that user.
 * Credentials accepted in the body (JSON or form) or with HTTP Basic auth.
 */
export async function POST(req: Request) {
  if (!(await rateLimit(`token:${clientIp(req)}`, 30, 60))) {
    return oauthError(429, "slow_down", "Too many requests");
  }
  const body = (await readBody(req)) ?? {};
  let clientId = typeof body.client_id === "string" ? body.client_id : "";
  let secret = typeof body.client_secret === "string" ? body.client_secret : "";
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.headers.get("authorization") ?? "");
  if (basic) {
    const [id, ...rest] = Buffer.from(basic[1]!, "base64").toString("utf8").split(":");
    clientId = decodeURIComponent(id ?? "");
    secret = decodeURIComponent(rest.join(":"));
  }
  const grant = typeof body.grant_type === "string" ? body.grant_type : "client_credentials";
  if (grant !== "client_credentials") return oauthError(400, "unsupported_grant_type", "Only client_credentials is supported");
  if (!clientId || !secret || clientId.length > 100 || secret.length > 200) {
    return oauthError(400, "invalid_request", "client_id and client_secret are required");
  }

  const rows = await sql<{ client_id: string; secret_hash: string; user_id: string }[]>`
    SELECT client_id, secret_hash, user_id FROM api_clients WHERE client_id = ${clientId}`;
  const client = rows[0];
  if (!client) {
    await burnPasswordTime(secret);
    return oauthError(401, "invalid_client", "Unknown client or wrong secret");
  }
  if (!(await verifyPassword(client.secret_hash, secret))) return oauthError(401, "invalid_client", "Unknown client or wrong secret");

  const token = randomToken();
  await sql`INSERT INTO api_tokens (token_hash, client_id, user_id, expires_at)
            VALUES (${sha256(token)}, ${client.client_id}, ${client.user_id}, now() + make_interval(secs => ${TOKEN_TTL}))`;
  await sql`DELETE FROM api_tokens WHERE expires_at < now()`;
  return NextResponse.json(
    { access_token: token, token_type: "Bearer", expires_in: TOKEN_TTL },
    { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
  );
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
