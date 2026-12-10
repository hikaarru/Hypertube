export const GENRES = [
  "Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family",
  "Fantasy", "Horror", "Music", "Mystery", "Romance", "Science Fiction", "Thriller", "War", "Western",
] as const;

const ALIASES: Record<string, (typeof GENRES)[number]> = {
  action: "Action", adventure: "Adventure", animation: "Animation", animated: "Animation", cartoon: "Animation",
  comedy: "Comedy", comedies: "Comedy", crime: "Crime", "film noir": "Crime", noir: "Crime",
  documentary: "Documentary", drama: "Drama", melodrama: "Drama", family: "Family",
  fantasy: "Fantasy", horror: "Horror", music: "Music", musical: "Music", musicals: "Music",
  mystery: "Mystery", romance: "Romance", "science fiction": "Science Fiction", "sci-fi": "Science Fiction",
  scifi: "Science Fiction", thriller: "Thriller", war: "War", western: "Western", westerns: "Western",
  martialarts: "Action", "martial arts": "Action", serial: "Adventure",
};

/** Map free-form source tags (archive.org subjects, PDT categories, TMDb genres) to our list. */
export function normalizeGenres(tags: unknown): string[] {
  const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(/[;,]/) : [];
  const out = new Set<string>();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const g = ALIASES[raw.trim().toLowerCase()];
    if (g) out.add(g);
  }
  return [...out].slice(0, 6);
}
