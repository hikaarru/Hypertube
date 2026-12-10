import "server-only";

function opt(name: string): string {
  return (process.env[name] ?? "").trim();
}

export const env = {
  appUrl: opt("APP_URL") || "http://localhost:3000",
  databaseUrl: opt("DATABASE_URL"),
  workerUrl: opt("WORKER_URL") || "http://worker:8000",
  workerKey: opt("WORKER_SHARED_SECRET"),
  smtp: {
    host: opt("SMTP_HOST") || "mail",
    port: Number(opt("SMTP_PORT") || 1025),
    user: opt("SMTP_USER"),
    pass: opt("SMTP_PASS"),
    from: opt("SMTP_FROM") || "Hypertube <no-reply@hypertube.local>",
  },
  oauth: {
    "42": { id: opt("FT_CLIENT_ID"), secret: opt("FT_CLIENT_SECRET") },
    github: { id: opt("GITHUB_CLIENT_ID"), secret: opt("GITHUB_CLIENT_SECRET") },
    google: { id: opt("GOOGLE_CLIENT_ID"), secret: opt("GOOGLE_CLIENT_SECRET") },
  },
  tmdbKey: opt("TMDB_API_KEY"),
  videoQuality: (opt("VIDEO_QUALITY") || "balanced") as "low" | "balanced" | "original",
  adminUsernames: opt("ADMIN_USERNAMES")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  uploadsDir: opt("UPLOADS_DIR") || "/uploads",
  catalogDisabled: opt("CATALOG_DISABLED") === "1",
};

export const secureCookies = env.appUrl.startsWith("https://");
