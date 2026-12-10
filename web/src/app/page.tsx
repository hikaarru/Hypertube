import Link from "next/link";
import { MovieCard } from "@/components/MovieCard";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { topMovies } from "@/lib/movies";

export default async function Home() {
  const [{ t }, user, top] = await Promise.all([getT(), getCurrentUser(), topMovies(12)]);
  return (
    <>
      <section className="hero">
        <h1>{t("home.title")}</h1>
        <p>{t("home.lead")}</p>
        <div>
          <Link className="btn primary" href={user ? "/library" : "/register"}>{user ? t("home.cta") : t("nav.register")}</Link>
        </div>
      </section>
      {top.length > 0 && (
        <section style={{ marginTop: 34 }}>
          <h2>{t("home.top")}</h2>
          <div className="movie-grid">
            {top.map((m) => (
              <MovieCard key={m.id} watchedLabel={t("library.watched")}
                m={{ id: m.id, title: m.name, year: m.year, rating: m.rating, poster_url: m.cover, source: "archive", watched: false }} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
