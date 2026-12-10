/* eslint-disable @typescript-eslint/no-explicit-any -- test helper: response bodies are asserted field by field */
import { randomBytes } from "node:crypto";
import postgres from "postgres";

export const BASE = process.env.HT_BASE_URL ?? "http://localhost:3000";
export const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";

// The suite registers many accounts from one address: reset that per-IP counter between users.
const db = process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} }) : null;
export async function resetRateLimits(prefix: string): Promise<void> {
  if (db) await db`DELETE FROM rate_limits WHERE key LIKE ${prefix + "%"}`;
}

export async function makeAdmin(id: string): Promise<void> {
  if (!db) throw new Error("DATABASE_URL needed");
  await db`UPDATE users SET is_admin = true WHERE id = ${id}`;
}

export type Res = { status: number; headers: Headers; body: any; text: string };

export class Client {
  cookie = "";
  constructor(public bearer?: string) {}

  async req(method: string, path: string, opts: { json?: unknown; form?: FormData; headers?: Record<string, string>; origin?: string | null } = {}): Promise<Res> {
    const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    if (this.bearer) headers.Authorization = `Bearer ${this.bearer}`;
    if (opts.origin !== null) headers.Origin = opts.origin ?? BASE;
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.form) body = opts.form;
    const res = await fetch(BASE + path, { method, headers, body, redirect: "manual" });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(";");
      if (pair!.startsWith("ht_session=")) this.cookie = pair!.endsWith("=") ? "" : pair!;
    }
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: res.status, headers: res.headers, body: parsed, text };
  }

  get = (p: string, o?: Parameters<Client["req"]>[2]) => this.req("GET", p, o);
  post = (p: string, json?: unknown, o?: Parameters<Client["req"]>[2]) => this.req("POST", p, { ...o, json });
  patch = (p: string, json?: unknown, o?: Parameters<Client["req"]>[2]) => this.req("PATCH", p, { ...o, json });
  put = (p: string, json?: unknown, o?: Parameters<Client["req"]>[2]) => this.req("PUT", p, { ...o, json });
  del = (p: string, o?: Parameters<Client["req"]>[2]) => this.req("DELETE", p, o);
}

export function uniq(prefix = "u"): string {
  return `${prefix}${randomBytes(4).toString("hex")}`;
}

export async function newUser(): Promise<{ client: Client; id: string; username: string; email: string; password: string }> {
  await resetRateLimits("register:");
  await resetRateLimits("login:");
  const c = new Client();
  const username = uniq("t_");
  const email = `${username}@example.com`;
  const password = "Sup3rSecret!";
  const r = await c.post("/api/auth/register", { email, username, first_name: "Test", last_name: "User", password });
  if (r.status !== 201) throw new Error(`register failed ${r.status} ${r.text}`);
  return { client: c, id: r.body.id, username, email, password };
}

export async function anyMovieId(c: Client): Promise<string> {
  const r = await c.get("/api/movies");
  return r.body[0].id;
}
