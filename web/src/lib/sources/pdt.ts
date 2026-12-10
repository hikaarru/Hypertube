import "server-only";
import { normalizeGenres } from "./genres";

/**
 * Source 2: publicdomaintorrents.info. The site has no search API, so we mirror its
 * category listings (refreshed daily) and search the mirror. Torrent links are resolved
 * from the movie page when a film is played.
 */
const BASE = "http://www.publicdomaintorrents.info";
export const PDT_CATEGORIES = [
  "action", "animation", "comedy", "drama", "family", "horror", "martialarts", "musicals",
  "mystery", "scifi", "serial", "war", "westerns",
] as const;

export type PdtItem = { movieId: string; title: string; genres: string[] };

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { "User-Agent": "Hypertube/1.0" } });
  if (!res.ok) throw new Error(`pdt_http_${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.toString("latin1");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseCategory(html: string, category: string): PdtItem[] {
  const out: PdtItem[] = [];
  const re = /<a href=["']?nshowmovie\.html\?movieid=(\d{1,6})["']?>([^<]{1,200})<\/a>/gi;
  for (const m of html.matchAll(re)) {
    const title = decodeEntities(m[2]!);
    if (title) out.push({ movieId: m[1]!, title, genres: normalizeGenres([category]) });
  }
  return out;
}

export async function pdtCatalog(): Promise<PdtItem[]> {
  const byId = new Map<string, PdtItem>();
  for (const cat of PDT_CATEGORIES) {
    try {
      const items = parseCategory(await getText(`${BASE}/nshowcat.html?category=${cat}`), cat);
      for (const it of items) {
        const prev = byId.get(it.movieId);
        if (prev) prev.genres = [...new Set([...prev.genres, ...it.genres])];
        else byId.set(it.movieId, it);
      }
    } catch {
      // a slow category page must not stop the others
    }
  }
  return [...byId.values()];
}

/** Resolve the main (full-size .avi or .mp4) torrent link from a PDT movie page. */
export async function pdtTorrentUrl(movieId: string): Promise<string | null> {
  if (!/^\d{1,6}$/.test(movieId)) return null;
  const html = await getText(`${BASE}/nshowmovie.html?movieid=${movieId}`);
  const links = [...html.matchAll(/btdownload\.php\?type=torrent&(?:amp;)?file=([A-Za-z0-9_.()'-]+\.torrent)/g)].map((m) => m[1]!);
  const main = links.find((f) => !/(_psp|_160|pocketpc|ipod)/i.test(f) && /\.avi\.torrent$/i.test(f)) ?? links.find((f) => !/(_psp|_160|pocketpc|ipod)/i.test(f));
  return main ? `http://www.publicdomaintorrents.com/bt/btdownload.php?type=torrent&file=${encodeURIComponent(main)}` : null;
}

export function normalizeTitle(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
