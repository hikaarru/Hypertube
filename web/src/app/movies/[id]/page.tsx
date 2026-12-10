import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { enrichMovie, ensureArchiveDetails } from "@/lib/catalog";
import { movieComments } from "@/lib/comments";
import { isUuid } from "@/lib/http";
import { getT } from "@/lib/i18n/server";
import { getMovie, getPeople } from "@/lib/movies";
import { Comments } from "./Comments";
import { Player } from "./Player";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const m = isUuid(id) ? await getMovie(id) : null;
  return { title: m?.title ?? "Movie" };
}

export default async function MoviePage({ params }: Props) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!user) redirect(`/login?next=/movies/${id}`);
  if (!isUuid(id)) notFound();
  const first = await getMovie(id);
  if (!first || first.hidden) notFound();
  await Promise.race([
    Promise.all([enrichMovie(id).catch(() => {}), ensureArchiveDetails(id).catch(() => {})]),
    new Promise((r) => setTimeout(r, 6000)),
  ]);
  const [movie, people, comments, { t }] = await Promise.all([getMovie(id), getPeople(id), movieComments(id), getT()]);
  if (!movie) notFound();

  const facts: [string, React.ReactNode][] = [];
  if (people.director.length) facts.push([t("movie.director"), people.director.join(", ")]);
  if (people.producer.length) facts.push([t("movie.producer"), people.producer.join(", ")]);
  if (people.writer.length) facts.push([t("movie.writer"), people.writer.join(", ")]);
  if (people.cast.length) facts.push([t("movie.cast"), people.cast.join(", ")]);
  facts.push([t("movie.year"), movie.year ?? "—"]);
  facts.push([t("movie.length"), movie.runtime_min ? `${movie.runtime_min} ${t("movie.minutes")}` : "—"]);
  facts.push([t("movie.rating"), movie.rating !== null ? <><span className="star">★</span> {movie.rating.toFixed(1)} / 10 <span className="muted small">(TMDb)</span></> : "—"]);
  facts.push([t("movie.source"), movie.source === "pdt" ? "publicdomaintorrents.info" : "archive.org"]);
  if (movie.license_url) {
    facts.push([t("movie.license"), <a key="l" href={movie.license_url} target="_blank" rel="noopener noreferrer">{movie.license_url.replace(/^https?:\/\//, "")}</a>]);
  }

  return (
    <article>
      <Player movieId={movie.id} title={movie.title} />
      <section className="movie-head">
        {movie.poster_url ? <img className="poster" src={movie.poster_url} alt="" referrerPolicy="no-referrer" /> : <div className="poster" />}
        <div>
          <h1>{movie.title}</h1>
          {movie.genres.length > 0 && (
            <div className="chips" aria-label={t("movie.genres")}>
              {movie.genres.map((g) => <span key={g} className="badge">{g}</span>)}
            </div>
          )}
          <dl className="facts">
            {facts.map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <h2 style={{ fontSize: "1.1rem" }}>{t("movie.summary")}</h2>
          <p style={{ whiteSpace: "pre-line" }}>{movie.summary ?? <span className="muted">{t("movie.noSummary")}</span>}</p>
        </div>
      </section>
      <Comments movieId={movie.id} initial={comments} me={{ id: user.id, username: user.username }} />
    </article>
  );
}
