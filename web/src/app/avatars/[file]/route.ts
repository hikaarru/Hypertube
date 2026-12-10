import { readFile } from "node:fs/promises";
import { avatarFilePath } from "@/lib/upload";

/** Serves re-encoded avatars. The name must match uuid.webp, so no path traversal is possible. */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const p = avatarFilePath(file);
  if (!p) return new Response("Not found", { status: 404 });
  try {
    const data = await readFile(p);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
