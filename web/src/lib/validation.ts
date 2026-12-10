import { z } from "zod";

// zod 4 probes `new Function` to speed up parsing; our CSP forbids eval, and Firefox logs the
// blocked probe in the console. Jitless mode skips it.
z.config({ jitless: true });
import { LANGUAGES } from "./i18n/languages";

const COMMON_PASSWORDS = new Set([
  "password", "password1", "password123", "12345678", "123456789", "qwerty123", "azerty123",
  "iloveyou", "11111111", "abc12345", "letmein1", "welcome1", "hypertube", "hypertube1",
]);

export const username = z
  .string()
  .trim()
  .min(3, "3 to 20 characters")
  .max(20, "3 to 20 characters")
  .regex(/^[A-Za-z0-9_]+$/, "Letters, digits and _ only");

export const email = z.string().trim().max(254, "Too long").pipe(z.email("Invalid email address"));

export const personName = z
  .string()
  .trim()
  .min(1, "Required")
  .max(50, "50 characters max")
  .regex(/^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u, "Letters, spaces, ' and - only");

export const password = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "128 characters max")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Use letters and digits")
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), "This password is too common");

export const language = z.enum(LANGUAGES.map((l) => l.code) as [string, ...string[]], {
  message: "Unsupported language",
});

export const registerSchema = z.object({
  email,
  username,
  first_name: personName,
  last_name: personName,
  password,
});

export const loginSchema = z.object({
  username: z.string().trim().min(1, "Required").max(254),
  password: z.string().min(1, "Required").max(128),
});

export const forgotSchema = z.object({
  email: z.string().trim().min(1, "Required").max(254),
});

export const resetSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/, "Invalid or expired link"),
  password,
});

export const profileUrl = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/, message: "Must be an http(s) URL" }));

export const userPatchSchema = z
  .object({
    username: username.optional(),
    email: email.optional(),
    password: password.optional(),
    first_name: personName.optional(),
    last_name: personName.optional(),
    language: language.optional(),
    profile_picture_url: profileUrl.optional(),
    current_password: z.string().max(128).optional(),
  })
  .strict();

export const commentBody = z
  .string()
  .trim()
  .min(1, "Comment cannot be empty")
  .max(1000, "1000 characters max");

export const commentCreateSchema = z.object({
  comment: commentBody,
  movie_id: z.uuid("Invalid movie id"),
});

export const commentPatchSchema = z.object({
  comment: commentBody,
  username: z.string().optional(),
});

export const SORTS = ["name", "year", "rating", "popularity"] as const;

export const librarySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  genre: z.string().trim().max(40).optional().default(""),
  yearFrom: z.coerce.number().int().min(1870).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1870).max(2100).optional(),
  ratingMin: z.coerce.number().min(0).max(10).optional(),
  sort: z.enum(SORTS).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  cursor: z.coerce.number().int().min(0).max(100000).optional().default(0),
});

export const apiClientSchema = z.object({
  name: z.string().trim().min(1, "Required").max(60, "60 characters max"),
});

/** Post-login redirect target: a local path only (no scheme, no `//host`, no backslash tricks). */
export function safeNextPath(next: unknown, fallback = "/library"): string {
  return typeof next === "string" && /^\/(?![/\\])[A-Za-z0-9/_-]*$/.test(next) ? next : fallback;
}
