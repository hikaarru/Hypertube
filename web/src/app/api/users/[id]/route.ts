import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { getViewer, revokeOtherSessions } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { apiError, badBody, clientIp, forbidden, invalid, isUuid, json, notFound, readBody, tooMany, unauthorized, methodNotAllowed } from "@/lib/http";
import { rateLimit } from "@/lib/security/ratelimit";
import { safeFetch, SafeFetchError } from "@/lib/security/safe-fetch";
import { deleteAvatar, MAX_AVATAR_BYTES, saveAvatar, UploadError } from "@/lib/upload";
import { getUserRow, isTaken, toPublicUser } from "@/lib/users";
import { userPatchSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/users/:id: public profile; email only for the owner. */
export async function GET(req: Request, ctx: Ctx) {
  const viewer = await getViewer(req);
  if (!viewer) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const row = await getUserRow(id);
  return row ? json(toPublicUser(row, viewer.id)) : notFound();
}

/**
 * PATCH /api/users/:id: owner only (403 otherwise).
 * JSON: username, email, password, first_name, last_name, language, profile_picture_url.
 * Changing email or password needs current_password (unless the account has none yet).
 * multipart/form-data: the same text fields plus an `avatar` file.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const viewer = await getViewer(req);
  if (!viewer) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await getUserRow(id))) return notFound();
  if (viewer.id !== id) return forbidden();
  if (!(await rateLimit(`user-patch:${viewer.id}:${clientIp(req)}`, 30, 600))) return tooMany();

  let body: Record<string, unknown> | null;
  let file: File | null = null;
  const type = req.headers.get("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_AVATAR_BYTES + 64 * 1024) {
      return apiError(413, "too_large", "Image must be 2 MB or less", { avatar: "Image must be 2 MB or less" });
    }
    const form = await req.formData().catch(() => null);
    if (!form) return badBody();
    body = {};
    for (const [k, v] of form.entries()) {
      if (k === "avatar" && v instanceof File) file = v;
      else if (typeof v === "string" && v !== "") body[k] = v;
    }
  } else {
    body = await readBody(req);
    if (!body) return badBody();
  }

  const parsed = userPatchSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { current_password: current, ...d } = parsed.data;
  if (!file && Object.keys(d).length === 0) {
    return apiError(422, "validation_failed", "Nothing to update", { _: "Send at least one field" });
  }

  // Account-takeover guard: a stolen session or token alone cannot change the sign-in credentials.
  // (Accounts created through OAuth have no password yet and may set one.)
  if (d.password || d.email) {
    const [{ password_hash: currentHash } = { password_hash: null }] =
      await sql<{ password_hash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${id}`;
    if (currentHash && !current) {
      return apiError(422, "validation_failed", "Current password required", { current_password: "Enter your current password" });
    }
    if (currentHash && !(await verifyPassword(currentHash, current!))) {
      return apiError(422, "validation_failed", "Wrong current password", { current_password: "Wrong password" });
    }
  }

  const conflicts: Record<string, string> = {};
  if (d.username && (await isTaken("username", d.username, id))) conflicts.username = "This username is already taken";
  if (d.email && (await isTaken("email", d.email, id))) conflicts.email = "This email is already registered";
  if (Object.keys(conflicts).length) return apiError(409, "conflict", "Already in use", conflicts);

  let avatar: string | null = null;
  try {
    if (file) {
      if (file.size > MAX_AVATAR_BYTES) throw new UploadError("Image must be 2 MB or less");
      avatar = await saveAvatar(Buffer.from(await file.arrayBuffer()));
    } else if (d.profile_picture_url) {
      const { body: img } = await safeFetch(d.profile_picture_url, MAX_AVATAR_BYTES);
      avatar = await saveAvatar(img);
    }
  } catch (e) {
    const field = file ? "avatar" : "profile_picture_url";
    if (e instanceof UploadError) return apiError(422, "invalid_image", e.message, { [field]: e.message });
    if (e instanceof SafeFetchError) return apiError(422, "invalid_image_url", "Could not import this image", { [field]: "Could not import this image" });
    throw e;
  }

  const hash = d.password ? await hashPassword(d.password) : null;
  const old = await sql<{ avatar_path: string | null }[]>`SELECT avatar_path FROM users WHERE id = ${id}`;
  await sql`
    UPDATE users SET
      username = COALESCE(${d.username ?? null}, username),
      email = COALESCE(${d.email ?? null}, email),
      first_name = COALESCE(${d.first_name ?? null}, first_name),
      last_name = COALESCE(${d.last_name ?? null}, last_name),
      language = COALESCE(${d.language ?? null}, language),
      password_hash = COALESCE(${hash}, password_hash),
      avatar_path = COALESCE(${avatar}, avatar_path),
      updated_at = now()
    WHERE id = ${id}`;
  if (avatar) await deleteAvatar(old[0]?.avatar_path ?? null);
  if (hash) {
    // Changing the password signs out every other browser session.
    await revokeOtherSessions(id, req);
  }
  const row = await getUserRow(id);
  return json(toPublicUser(row!, viewer.id));
}

const notAllowed = methodNotAllowed(["GET", "PATCH"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as DELETE };
