import { randomToken, sha256 } from "@/lib/auth/crypto";
import { sql } from "@/lib/db";
import { env } from "@/lib/env";
import { badBody, clientIp, invalid, json, readBody, tooMany, methodNotAllowed } from "@/lib/http";
import { DICTS } from "@/lib/i18n/dict";
import { isLang } from "@/lib/i18n/languages";
import { sendMail } from "@/lib/mail";
import { rateLimit } from "@/lib/security/ratelimit";
import { forgotSchema } from "@/lib/validation";

const SUBJECT: Record<string, string> = {
  en: "Reset your Hypertube password",
  fr: "Réinitialisez votre mot de passe Hypertube",
  es: "Restablece tu contraseña de Hypertube",
};

export async function POST(req: Request) {
  const body = await readBody(req);
  if (!body) return badBody();
  const parsed = forgotSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const ident = parsed.data.email;
  if (!(await rateLimit(`forgot:${clientIp(req)}`, 10, 3600)) || !(await rateLimit(`forgot-id:${ident.toLowerCase()}`, 3, 3600))) {
    return tooMany();
  }

  // Accept the email (or the username): same answer either way, so accounts cannot be enumerated.
  const rows = await sql<{ id: string; email: string; username: string; language: string }[]>`
    SELECT id, email, username, language FROM users WHERE email = ${ident} OR username = ${ident} LIMIT 1`;
  const user = rows[0];
  if (user) {
    const token = randomToken();
    await sql`INSERT INTO password_resets (token_hash, user_id, expires_at)
              VALUES (${sha256(token)}, ${user.id}, now() + interval '1 hour')`;
    const lang = isLang(user.language) ? user.language : "en";
    const link = `${env.appUrl}/reset-password?token=${token}`;
    const greeting = lang === "fr" ? "Bonjour" : lang === "es" ? "Hola" : "Hello";
    await sendMail(
      user.email,
      SUBJECT[lang]!,
      `${greeting} ${user.username},\n\n${DICTS[lang]["auth.resetTitle"]}:\n${link}\n\n(1h)\n\nHypertube`,
    ).catch((e: Error) => console.error(`[mail] reset email failed: ${e.message}`));
  }
  return json({ ok: true }, 202);
}

const notAllowed = methodNotAllowed(["POST"]);
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
