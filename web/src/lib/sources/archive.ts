import "server-only";
import { normalizeGenres } from "./genres";
import { ARCHIVE_LEGAL_QUERY, isDenied, licenseOk } from "./legal";

/** Source 1: archive.org (advancedsearch JSON API + item metadata API). */

export type ArchiveItem = {
  identifier: string;
  title: string;
  year: number | null;
  downloads: number;
  licenseUrl: string | null;
  genres: string[];
};

const ID_RE = /^[A-Za-z0-9._-]{1,200}$/;

export function isArchiveId(v: string): boolean {
  return ID_RE.test(v);
}

function toYear(v: unknown): number | null {
  const n = Number(String(v ?? "").slice(0, 4));
  return Number.isInteger(n) && n > 1870 && n < 2100 ? n : null;
}

function cleanTitle(t: unknown): string {
  return String(Array.isArray(t) ? t[0] : t ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Escape a user query for the archive.org Lucene syntax: keep words only. */
export function archiveTerms(q: string): string {
  return q
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 8)
    .map((w) => w.replace(/['-]/g, ""))
    .filter(Boolean)
    .join(" ");
}

export async function archiveSearch(opts: { query?: string; rows: number; page?: number; identifier?: string }): Promise<ArchiveItem[]> {
  let q = ARCHIVE_LEGAL_QUERY;
  if (opts.identifier) {
    if (!isArchiveId(opts.identifier)) return [];
    q += ` AND identifier:"${opts.identifier}"`;
  }
  if (opts.query) {
    const terms = archiveTerms(opts.query);
    if (!terms) return [];
    q += ` AND title:(${terms})`;
  }
  const params = new URLSearchParams({ q, rows: String(opts.rows), page: String(opts.page ?? 1), output: "json" });
  for (const f of ["identifier", "title", "year", "downloads", "licenseurl", "subject"]) params.append("fl[]", f);
  params.append("sort[]", "downloads desc");
  const res = await fetch(`https://archive.org/advancedsearch.php?${params}`, {
    signal: AbortSignal.timeout(15000),
    headers: { "User-Agent": "Hypertube/1.0" },
  });
  if (!res.ok) throw new Error(`archive_http_${res.status}`);
  const data = (await res.json()) as { response?: { docs?: Record<string, unknown>[] } };
  const out: ArchiveItem[] = [];
  for (const d of data.response?.docs ?? []) {
    const identifier = String(d.identifier ?? "");
    const title = cleanTitle(d.title);
    const year = toYear(d.year);
    const licenseUrl = typeof d.licenseurl === "string" ? d.licenseurl : null;
    if (!isArchiveId(identifier) || !title || isDenied(identifier, title) || !licenseOk(licenseUrl, year)) continue;
    out.push({ identifier, title, year, downloads: Number(d.downloads ?? 0) || 0, licenseUrl, genres: normalizeGenres(d.subject) });
  }
  return out;
}

export type ArchiveDetails = {
  summary: string | null;
  runtimeMin: number | null;
  director: string | null;
  files: { name: string; format: string; size: number; original: boolean }[];
};

function stripHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function parseRuntime(v: unknown): number | null {
  const s = String(v ?? "");
  const hms = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(s);
  if (hms) return Number(hms[1]) * 60 + Number(hms[2]);
  const ms = /^(\d+):(\d{1,2})$/.exec(s);
  if (ms) return Number(ms[1]);
  const min = /(\d+)\s*min/i.exec(s);
  return min ? Number(min[1]) : null;
}

export async function archiveDetails(identifier: string): Promise<ArchiveDetails | null> {
  if (!isArchiveId(identifier)) return null;
  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
    signal: AbortSignal.timeout(15000),
    headers: { "User-Agent": "Hypertube/1.0" },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { metadata?: Record<string, unknown>; files?: Record<string, unknown>[] };
  const md = data.metadata ?? {};
  const desc = Array.isArray(md.description) ? md.description.join("\n") : md.description;
  return {
    summary: typeof desc === "string" ? stripHtml(desc).slice(0, 4000) || null : null,
    runtimeMin: parseRuntime(md.runtime),
    director: typeof md.director === "string" ? md.director.slice(0, 200) : null,
    files: (data.files ?? []).map((f) => ({
      name: String(f.name ?? ""),
      format: String(f.format ?? ""),
      size: Number(f.size ?? 0) || 0,
      original: f.source === "original",
    })),
  };
}

const VIDEO_RE = /\.(mp4|m4v|mkv|webm|avi|mpe?g|mov|ogv|wmv|flv|divx)$/i;

/** Pick the file to stream, according to VIDEO_QUALITY. */
export function pickVideoFile(files: ArchiveDetails["files"], quality: "low" | "balanced" | "original"): string | null {
  const videos = files.filter((f) => VIDEO_RE.test(f.name) && f.size > 0 && !f.name.includes("/"));
  if (!videos.length) return null;
  const small = videos.find((f) => /_512kb\.mp4$/i.test(f.name));
  const h264 = videos
    .filter((f) => /\.mp4$/i.test(f.name) && !/_512kb\.mp4$/i.test(f.name) && /h\.?264|mpeg4/i.test(f.format))
    .sort((a, b) => a.size - b.size)[0];
  const original = videos.filter((f) => f.original).sort((a, b) => b.size - a.size)[0];
  const order = quality === "low" ? [small, h264, original] : quality === "original" ? [original, h264, small] : [h264, small, original];
  return order.find(Boolean)?.name ?? videos[0]!.name;
}

export function archiveTorrentUrl(identifier: string): string {
  return `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(identifier)}_archive.torrent`;
}

export function archiveCover(identifier: string): string {
  return `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
}
