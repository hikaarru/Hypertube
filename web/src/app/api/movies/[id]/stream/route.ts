import { getViewer } from "@/lib/auth/session";
import { apiError, isUuid, notFound, unauthorized, methodNotAllowed } from "@/lib/http";
import { workerStream } from "@/lib/worker";

const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];

/**
 * GET /api/movies/:id/stream: authenticated proxy to the worker.
 * Native files: byte ranges (206). Converted files: fragmented MP4 from ?t=<seconds>, optionally ?h=<height>.
 * Closing the request (seek, tab closed) aborts the upstream read and stops ffmpeg.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getViewer(req))) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const tRaw = new URL(req.url).searchParams.get("t");
  const t = tRaw !== null && /^\d{1,6}(\.\d{1,3})?$/.test(tRaw) ? Number(tRaw) : null;
  // Bonus: ?h=<height> asks for a lower resolution (whitelisted again by the worker).
  const hRaw = new URL(req.url).searchParams.get("h");
  const height = hRaw !== null && /^(240|360|480|720|1080)$/.test(hRaw) ? Number(hRaw) : null;

  let upstream: Response;
  try {
    upstream = await workerStream(id, req, t, height);
  } catch {
    return apiError(503, "worker_unavailable", "Streaming service unavailable");
  }
  if (upstream.status === 409) return apiError(409, "not_ready", "Call POST /api/movies/:id/play first");
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of PASS_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

const notAllowed = methodNotAllowed(["GET"]);
export { notAllowed as POST, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
