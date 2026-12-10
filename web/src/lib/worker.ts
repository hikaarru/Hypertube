import "server-only";
import { env } from "./env";

/** Client for the internal streaming worker (never exposed to browsers). */
export type WorkerStatus = {
  status: string;
  error: string | null;
  swarm: string | null;
  progress: number;
  downloadRate: number;
  peers: number;
  buffered: number;
  mode: "native" | "remux" | "transcode" | null;
  duration: number | null;
  subtitles: string[];
  complete: boolean;
};

export type WorkerSource = { kind: "pdt" | "archive"; torrentUrl: string; preferFile?: string | null };

function headers(extra?: HeadersInit): Headers {
  const h = new Headers(extra);
  h.set("X-Worker-Key", env.workerKey);
  return h;
}

export async function workerEnsure(movieId: string, body: { sources: WorkerSource[]; languages: string[]; imdbId: string | null }): Promise<WorkerStatus> {
  const res = await fetch(`${env.workerUrl}/jobs/${movieId}`, {
    method: "POST",
    headers: headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`worker_${res.status}`);
  return (await res.json()) as WorkerStatus;
}

export async function workerStream(movieId: string, req: Request, t: number | null, height: number | null = null): Promise<Response> {
  const h = headers();
  const range = req.headers.get("range");
  if (range) h.set("Range", range);
  const q = new URLSearchParams();
  if (t !== null) q.set("t", t.toFixed(3));
  if (height !== null) q.set("h", String(height));
  const qs = q.size ? `?${q}` : "";
  return fetch(`${env.workerUrl}/stream/${movieId}${qs}`, { headers: h, signal: req.signal });
}

export async function workerSubtitle(movieId: string, lang: string, offset: number): Promise<Response> {
  return fetch(`${env.workerUrl}/subs/${movieId}/${lang}.vtt?offset=${offset.toFixed(3)}`, {
    headers: headers(),
    signal: AbortSignal.timeout(10000),
  });
}

export async function workerDelete(movieId: string): Promise<void> {
  await fetch(`${env.workerUrl}/jobs/${movieId}`, { method: "DELETE", headers: headers(), signal: AbortSignal.timeout(15000) });
}
