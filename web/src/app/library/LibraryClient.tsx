"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/I18n";
import { MovieCard, type CardMovie } from "@/components/MovieCard";
import { api } from "@/components/useApi";

type Filters = { q: string; genre: string; yearFrom: string; yearTo: string; ratingMin: string; sort: string; order: string };
const EMPTY: Filters = { q: "", genre: "", yearFrom: "", yearTo: "", ratingMin: "", sort: "", order: "" };

export function LibraryClient({ genres }: { genres: string[] }) {
  const { t } = useT();
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [query, setQuery] = useState<Filters>(EMPTY); // debounced copy actually sent
  const [items, setItems] = useState<CardMovie[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const generation = useRef(0);

  const lastSent = useRef<string | null>(null);

  const load = useCallback(
    async (q: Filters, cursor: number, gen: number) => {
      setLoading(true);
      setError(false);
      const qs = new URLSearchParams({ cursor: String(cursor) });
      for (const [k, v] of Object.entries(q)) if (v) qs.set(k, v);
      const r = await api<{ items: CardMovie[]; next_cursor: number | null }>(`/api/library?${qs}`);
      if (gen !== generation.current) return; // a newer search started meanwhile
      setLoading(false);
      if (!r.ok) {
        if (r.status === 401) router.replace("/login?next=/library");
        setError(true);
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return cursor === 0 ? r.data.items : [...prev, ...r.data.items.filter((i) => !seen.has(i.id))];
      });
      setNext(r.data.next_cursor);
    },
    [router],
  );

  // New filters (search typing is debounced): restart from the first page, which replaces the list.
  useEffect(() => {
    const key = JSON.stringify(filters);
    if (key === lastSent.current) return;
    const id = setTimeout(() => {
      lastSent.current = key;
      generation.current += 1;
      setQuery(filters);
      void load(filters, 0, generation.current);
    }, filters.q !== query.q ? 400 : 0);
    return () => clearTimeout(id);
  }, [filters, query.q, load]);

  // Infinite scroll: load the next page when the sentinel becomes visible. No "next page" link.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !error && next !== null && next > 0) void load(query, next, generation.current);
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [load, query, loading, error, next]);

  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters((f) => ({ ...f, [k]: e.target.value }));

  const years = Array.from({ length: 2026 - 1895 + 1 }, (_, i) => 2026 - i);

  return (
    <>
      <h1 className="sr-only">{t("nav.library")}</h1>
      <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(filters); }}>
        <div className="field search">
          <label htmlFor="q">{t("library.search")}</label>
          <input id="q" className="input" type="search" value={filters.q} onChange={set("q")} placeholder={t("library.search")}
            maxLength={100} autoComplete="off" data-testid="search" />
        </div>
        <div className="field">
          <label htmlFor="genre">{t("library.genre")}</label>
          <select id="genre" className="input" value={filters.genre} onChange={set("genre")}>
            <option value="">{t("library.allGenres")}</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="yearFrom">{t("library.yearFrom")}</label>
          <select id="yearFrom" className="input" value={filters.yearFrom} onChange={set("yearFrom")}>
            <option value="">—</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="yearTo">{t("library.yearTo")}</label>
          <select id="yearTo" className="input" value={filters.yearTo} onChange={set("yearTo")}>
            <option value="">—</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ratingMin">{t("library.ratingMin")}</label>
          <select id="ratingMin" className="input" value={filters.ratingMin} onChange={set("ratingMin")}>
            <option value="">—</option>
            {[5, 6, 7, 8, 9].map((r) => <option key={r} value={r}>{r}+</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sort">{t("library.sort")}</label>
          <select id="sort" className="input" value={`${filters.sort}:${filters.order}`} data-testid="sort"
            onChange={(e) => { const [sort, order] = e.target.value.split(":"); setFilters((f) => ({ ...f, sort: sort!, order: order! })); }}>
            <option value=":">{filters.q ? t("library.sort.name") : t("library.sort.popularity")}</option>
            <option value="name:asc">{t("library.sort.name")} ↑</option>
            <option value="name:desc">{t("library.sort.name")} ↓</option>
            <option value="year:desc">{t("library.sort.year")} ↓</option>
            <option value="year:asc">{t("library.sort.year")} ↑</option>
            <option value="rating:desc">{t("library.sort.rating")} ↓</option>
            <option value="popularity:desc">{t("library.sort.popularity")} ↓</option>
          </select>
        </div>
      </form>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{query.q ? t("library.results") : t("library.popular")}</h2>
        {JSON.stringify(filters) !== JSON.stringify(EMPTY) && (
          <button type="button" className="btn sm" onClick={() => setFilters(EMPTY)}>{t("library.reset")}</button>
        )}
      </div>

      <div className="movie-grid" data-testid="movie-grid">
        {items.map((m) => <MovieCard key={m.id} m={m} watchedLabel={t("library.watched")} />)}
      </div>

      <div ref={sentinel} className="sentinel" aria-hidden="true" />
      {loading && <div className="center" role="status" aria-live="polite"><div className="spinner" /><span className="sr-only">{t("common.loading")}</span></div>}
      {error && (
        <div className="center">
          <p>{t("common.error")}</p>
          <button className="btn" type="button" onClick={() => void load(query, next ?? 0, generation.current)}>{t("common.retry")}</button>
        </div>
      )}
      {!loading && !error && items.length === 0 && <p className="center">{t("library.empty")}</p>}
      {!loading && !error && items.length > 0 && next === null && <p className="center small">{t("library.end")}</p>}
    </>
  );
}
