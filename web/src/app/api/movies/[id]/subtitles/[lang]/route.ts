import { getViewer } from "@/lib/auth/session";
import { isUuid, notFound, unauthorized, methodNotAllowed } from "@/lib/http";
import { workerSubtitle } from "@/lib/worker";

/** GET /api/movies/:id/subtitles/:lang?offset=<s>: WebVTT, shifted after a converted-stream seek. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; lang: string }> }) {
  if (!(await getViewer(req))) return unauthorized();
  const { id, lang } = await ctx.params;
  if (!isUuid(id) || !/^[a-z]{2}$/.test(lang)) return notFound();
  const off = Number(new URL(req.url).searchParams.get("offset") ?? 0);
  const res = await workerSubtitle(id, lang, Number.isFinite(off) && off > 0 ? Math.min(off, 86400) : 0).catch(() => null);
  if (!res || !res.ok) return notFound();
  return new Response(await res.text(), {
    headers: { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
