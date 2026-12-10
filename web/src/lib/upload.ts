import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { env } from "./env";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_RE = /^[0-9a-f-]{36}\.webp$/;

export class UploadError extends Error {}

/** Recognise the image by its magic bytes, never by name or declared type. */
export function sniffImage(buf: Buffer): "png" | "jpeg" | "webp" | "gif" | null {
  if (buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  const sig = buf.subarray(0, 6).toString("ascii");
  if (sig === "GIF87a" || sig === "GIF89a") return "gif";
  return null;
}

function avatarsDir(): string {
  return path.join(env.uploadsDir, "avatars");
}

/**
 * Validate and re-encode: size cap, magic bytes, decode with a pixel limit, strip metadata,
 * output a fresh 256x256 WebP. Anything that is not a real image is rejected.
 */
export async function saveAvatar(buf: Buffer): Promise<string> {
  if (buf.length === 0 || buf.length > MAX_AVATAR_BYTES) throw new UploadError("Image must be 2 MB or less");
  if (!sniffImage(buf)) throw new UploadError("Only PNG, JPEG, WebP or GIF images are accepted");
  let out: Buffer;
  try {
    out = await sharp(buf, { limitInputPixels: 40_000_000, animated: false })
      .rotate()
      .resize(256, 256, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new UploadError("This file is not a valid image");
  }
  await mkdir(avatarsDir(), { recursive: true });
  const name = `${randomUUID()}.webp`;
  await writeFile(path.join(avatarsDir(), name), out, { mode: 0o644 });
  return name;
}

export async function deleteAvatar(name: string | null): Promise<void> {
  if (!name || !AVATAR_RE.test(name)) return;
  await unlink(path.join(avatarsDir(), name)).catch(() => {});
}

export function avatarFilePath(name: string): string | null {
  return AVATAR_RE.test(name) ? path.join(avatarsDir(), name) : null;
}

export function avatarUrl(name: string | null): string | null {
  return name ? `/avatars/${name}` : null;
}
