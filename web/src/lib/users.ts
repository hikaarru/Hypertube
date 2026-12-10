import "server-only";
import { randomInt } from "node:crypto";
import { sql } from "./db";
import { env } from "./env";
import { avatarUrl } from "./upload";

export type PublicUser = {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  profile_picture_url: string | null;
  created_at: string;
  email?: string;
  language?: string;
};

type Row = {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_path: string | null;
  created_at: Date;
  email: string;
  language: string;
};

/** The email (and language) are only ever included for the profile owner. */
export function toPublicUser(row: Row, viewerId: string | null): PublicUser {
  const base: PublicUser = {
    id: row.id,
    username: row.username,
    first_name: row.first_name,
    last_name: row.last_name,
    profile_picture_url: avatarUrl(row.avatar_path),
    created_at: row.created_at.toISOString(),
  };
  if (viewerId === row.id) {
    base.email = row.email;
    base.language = row.language;
  }
  return base;
}

export async function getUserRow(id: string): Promise<Row | null> {
  const rows = await sql<Row[]>`
    SELECT id, username, first_name, last_name, avatar_path, created_at, email, language FROM users WHERE id = ${id}`;
  return rows[0] ?? null;
}

export async function isTaken(field: "username" | "email", value: string, exceptId?: string): Promise<boolean> {
  const rows =
    field === "username"
      ? await sql`SELECT 1 FROM users WHERE username = ${value} AND id IS DISTINCT FROM ${exceptId ?? null}`
      : await sql`SELECT 1 FROM users WHERE email = ${value} AND id IS DISTINCT FROM ${exceptId ?? null}`;
  return rows.length > 0;
}

export function isAdminUsername(username: string): boolean {
  return env.adminUsernames.includes(username.toLowerCase());
}

/** Turn a provider login into a free, valid username. */
export async function freeUsername(seed: string): Promise<string> {
  let base = seed.replace(/[^A-Za-z0-9_]/g, "").slice(0, 16);
  if (base.length < 3) base = `user${base}`;
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, 15)}${randomInt(1000, 99999)}`;
    if (!(await isTaken("username", candidate))) return candidate;
  }
  return `user${randomInt(1_000_000, 9_999_999)}`;
}
