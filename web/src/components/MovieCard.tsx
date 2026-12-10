import Link from "next/link";

export type CardMovie = {
  id: string;
  title: string;
  year: number | null;
  rating: number | null;
  poster_url: string | null;
  source: string;
  watched: boolean;
};

const PLACEHOLDER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3"><rect width="2" height="3" fill="#1e2430"/><text x="1" y="1.7" font-size=".8" text-anchor="middle" fill="#3a4357">🎬</text></svg>',
  );

export function MovieCard({ m, watchedLabel }: { m: CardMovie; watchedLabel: string }) {
  return (
    <Link href={`/movies/${m.id}`} prefetch={false} className={`movie-card${m.watched ? " watched" : ""}`} data-testid="movie-card" data-watched={m.watched}>
      <img className="cover" src={m.poster_url ?? PLACEHOLDER} alt="" loading="lazy" referrerPolicy="no-referrer" />
      {m.watched && <span className="badge watched">✓ {watchedLabel}</span>}
      <span className="badge src">{m.source === "pdt" ? "PDT" : "archive.org"}</span>
      <span className="meta">
        <span className="title">{m.title}</span>
        <span className="sub">
          <span>{m.year ?? "—"}</span>
          <span>{m.rating !== null ? <><span className="star">★</span> {m.rating.toFixed(1)}</> : "—"}</span>
        </span>
      </span>
    </Link>
  );
}
