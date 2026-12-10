import { describe, expect, it } from "vitest";
import { anyMovieId, BASE, Client, makeAdmin, newUser } from "./helpers";

async function tokenFor(c: Client): Promise<string> {
  const created = await c.post("/api/oauth/clients", { name: "tests" });
  expect(created.status).toBe(201);
  const r = await new Client().req("POST", "/api/oauth/token", {
    json: { grant_type: "client_credentials", client_id: created.body.client_id, client_secret: created.body.client_secret },
    origin: null,
  });
  expect(r.status).toBe(200);
  expect(r.body.token_type).toBe("Bearer");
  return r.body.access_token;
}

describe("POST /api/oauth/token (A1)", () => {
  it("issues a Bearer token for client + secret (JSON, form or Basic)", async () => {
    const u = await newUser();
    const created = await u.client.post("/api/oauth/clients", { name: "cli" });
    const { client_id, client_secret } = created.body;
    const form = await fetch(`${BASE}/api/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id, client_secret }),
    });
    expect(form.status).toBe(200);
    const basic = await fetch(`${BASE}/api/oauth/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${client_id}:${client_secret}`).toString("base64")}` },
    });
    expect(basic.status).toBe(200);
    const token = (await basic.json()).access_token;
    const me = await new Client(token).get(`/api/users/${u.id}`);
    expect(me.body.email).toBe(u.email); // the token acts as its owner
  });

  it("rejects bad credentials and grants", async () => {
    const c = new Client();
    expect((await c.req("POST", "/api/oauth/token", { json: { client_id: "ht_x", client_secret: "nope" }, origin: null })).status).toBe(401);
    expect((await c.req("POST", "/api/oauth/token", { json: { grant_type: "password" }, origin: null })).body.error).toBe("unsupported_grant_type");
    expect((await c.req("POST", "/api/oauth/token", { json: {}, origin: null })).status).toBe(400);
  });

  it("rejects an invalid Bearer token with 401", async () => {
    expect((await new Client("not-a-real-token").get("/api/users")).status).toBe(401);
  });
});

describe("users (A2, A3, U7, U8)", () => {
  it("lists users with id + username only", async () => {
    const u = await newUser();
    const r = await new Client(await tokenFor(u.client)).get("/api/users");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body[0]).sort()).toEqual(["id", "username"]);
  });

  it("hides the email from everybody but the owner", async () => {
    const a = await newUser();
    const b = await newUser();
    const seen = await b.client.get(`/api/users/${a.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.username).toBe(a.username);
    expect(seen.body).toHaveProperty("profile_picture_url");
    expect(seen.body).not.toHaveProperty("email");
    expect(seen.text).not.toContain(a.email);
  });

  it("only lets owners PATCH (403 otherwise), validates, and detects conflicts", async () => {
    const a = await newUser();
    const b = await newUser();
    const tb = await tokenFor(b.client);
    expect((await new Client(tb).patch(`/api/users/${a.id}`, { username: "stolen" })).status).toBe(403);
    expect((await new Client(tb).patch(`/api/users/00000000-0000-4000-8000-000000000000`, { username: "x" })).status).toBe(404);
    expect((await new Client().patch(`/api/users/${a.id}`, { username: "x" })).status).toBe(401);

    const ta = await tokenFor(a.client);
    const ok = await new Client(ta).patch(`/api/users/${a.id}`, { first_name: "Renamed", language: "fr" });
    expect(ok.status).toBe(200);
    expect(ok.body.first_name).toBe("Renamed");
    expect((await new Client(ta).patch(`/api/users/${a.id}`, { email: "bad" })).status).toBe(422);
    // credentials need the current password (stolen session / token cannot take the account over)
    const noCurrent = await new Client(ta).patch(`/api/users/${a.id}`, { password: "N3wPassword!" });
    expect(noCurrent.status).toBe(422);
    expect(noCurrent.body.error.fields).toHaveProperty("current_password");
    expect((await new Client(ta).patch(`/api/users/${a.id}`, { email: "x@example.com", current_password: "nope" })).status).toBe(422);
    expect((await new Client(ta).patch(`/api/users/${a.id}`, { password: "N3wPassword!", current_password: a.password })).status).toBe(200);
    expect((await new Client(ta).patch(`/api/users/${a.id}`, { is_admin: true })).status).toBe(422);
    expect((await new Client(ta).patch(`/api/users/${a.id}`, { username: b.username })).status).toBe(409);
  });

  it("stores names as text: HTML is never interpreted", async () => {
    const a = await newUser();
    const r = await a.client.patch(`/api/users/${a.id}`, { first_name: "<script>alert(1)</script>" });
    expect(r.status).toBe(422);
  });
});

describe("avatar uploads (G5c)", () => {
  const png1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  async function upload(c: Client, id: string, data: Buffer, name: string, type: string) {
    const form = new FormData();
    form.set("avatar", new Blob([new Uint8Array(data)], { type }), name);
    return c.req("PATCH", `/api/users/${id}`, { form });
  }

  it("accepts a real image and re-encodes it to WebP", async () => {
    const u = await newUser();
    const r = await upload(u.client, u.id, png1x1, "me.png", "image/png");
    expect(r.status).toBe(200);
    expect(r.body.profile_picture_url).toMatch(/^\/avatars\/[0-9a-f-]{36}\.webp$/);
    const img = await fetch(BASE + r.body.profile_picture_url);
    expect(img.headers.get("content-type")).toBe("image/webp");
  });

  it("rejects scripts, SVG, polyglots and oversized files", async () => {
    const u = await newUser();
    const cases: [Buffer, string, string][] = [
      [Buffer.from("<?php system($_GET['c']); ?>"), "shell.php", "image/png"],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), "x.svg", "image/svg+xml"],
      [Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("<script>alert(1)</script>")]), "fake.png", "image/png"],
      [Buffer.alloc(3 * 1024 * 1024, 1), "big.png", "image/png"],
    ];
    for (const [data, name, type] of cases) {
      const r = await upload(u.client, u.id, data, name, type);
      expect([413, 422]).toContain(r.status);
    }
  });

  it("refuses internal URLs for remote pictures (SSRF)", async () => {
    const u = await newUser();
    for (const url of ["http://127.0.0.1:3000/", "http://worker:8000/health", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "file:///etc/passwd", "http://localhost:8025/"]) {
      const r = await u.client.patch(`/api/users/${u.id}`, { profile_picture_url: url });
      expect(r.status, url).toBe(422);
    }
  });

  it("cannot read files outside the avatars folder", async () => {
    for (const path of ["/avatars/..%2F..%2Fetc%2Fpasswd", "/avatars/%2e%2e%2f%2e%2e%2fetc%2fpasswd", "/avatars/x.webp%00.png"]) {
      const r = await fetch(BASE + path);
      expect([400, 404], path).toContain(r.status);
      expect(await r.text()).not.toContain("root:");
    }
  });
});

describe("movies (A4)", () => {
  it("GET /api/movies is public and lists id + name", async () => {
    const r = await new Client().get("/api/movies");
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(0);
    expect(r.body[0]).toHaveProperty("id");
    expect(r.body[0]).toHaveProperty("name");
  });

  it("GET /api/movies/:id needs auth and returns the collected fields", async () => {
    const u = await newUser();
    const id = await anyMovieId(u.client);
    expect((await new Client().get(`/api/movies/${id}`)).status).toBe(401);
    const r = await u.client.get(`/api/movies/${id}`);
    expect(r.status).toBe(200);
    for (const k of ["id", "name", "imdb_rating", "year", "length", "available_subtitles", "comments_count"]) expect(r.body).toHaveProperty(k);
    expect((await u.client.get("/api/movies/00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await u.client.get("/api/movies/not-a-uuid")).status).toBe(404);
  });

  it("admin-only routes refuse normal users", async () => {
    const u = await newUser();
    expect((await u.client.post("/api/movies", { archive_id: "his_girl_friday" })).status).toBe(403);
    expect((await u.client.del(`/api/movies/${await anyMovieId(u.client)}`)).status).toBe(403);
  });
});

describe("admin movie management (bonus B4)", () => {
  it("adds a legal archive.org film, refuses illegal ones, and deletes it", async () => {
    const u = await newUser();
    await makeAdmin(u.id);
    const c = new Client(await tokenFor(u.client));
    expect((await c.post("/api/movies", { archive_id: "../../etc/passwd" })).status).toBe(422);
    expect((await c.post("/api/movies", { archive_id: "this_item_does_not_exist_ht_test" })).status).toBe(422);
    const added = await c.post("/api/movies", { archive_id: "his_girl_friday" });
    expect(added.status).toBe(201);
    expect(added.headers.get("location")).toBe(`/api/movies/${added.body.id}`);
    expect((await c.get(`/api/movies/${added.body.id}`)).status).toBe(200);
    expect((await c.del(`/api/movies/${added.body.id}`)).status).toBe(204);
    expect((await c.get(`/api/movies/${added.body.id}`)).status).toBe(404);
  });
});

describe("comments (A5, V3)", () => {
  it("full CRUD with ownership checks", async () => {
    const a = await newUser();
    const b = await newUser();
    const movieId = await anyMovieId(a.client);
    const ta = new Client(await tokenFor(a.client));

    const created = await ta.post(`/api/movies/${movieId}/comments`, { comment: "Great <b>film</b> <script>alert(1)</script>" });
    expect(created.status).toBe(201);
    expect(created.headers.get("location")).toBe(`/api/comments/${created.body.id}`);
    expect(created.body.username).toBe(a.username);
    expect(created.body.comment).toContain("<script>"); // stored as text; React renders it inert

    const viaRoot = await ta.post("/api/comments", { comment: "Second", movie_id: movieId });
    expect(viaRoot.status).toBe(201);

    const one = await b.client.get(`/api/comments/${created.body.id}`);
    expect(one.status).toBe(200);
    for (const k of ["id", "comment", "username", "date"]) expect(one.body).toHaveProperty(k);

    const list = await b.client.get("/api/comments");
    expect(list.body.some((c: { id: string }) => c.id === created.body.id)).toBe(true);
    const forMovie = await b.client.get(`/api/movies/${movieId}/comments`);
    expect(forMovie.body.some((c: { id: string }) => c.id === viaRoot.body.id)).toBe(true);

    expect((await b.client.patch(`/api/comments/${created.body.id}`, { comment: "pwned" })).status).toBe(403);
    expect((await b.client.del(`/api/comments/${created.body.id}`)).status).toBe(403);
    expect((await ta.patch(`/api/comments/${created.body.id}`, { comment: "Edited", username: b.username })).status).toBe(422);
    const edited = await ta.patch(`/api/comments/${created.body.id}`, { comment: "Edited" });
    expect(edited.status).toBe(200);
    expect(edited.body.comment).toBe("Edited");
    expect((await ta.del(`/api/comments/${created.body.id}`)).status).toBe(204);
    expect((await ta.get(`/api/comments/${created.body.id}`)).status).toBe(404);
  });

  it("validates content and the target movie", async () => {
    const a = await newUser();
    const movieId = await anyMovieId(a.client);
    expect((await a.client.post(`/api/movies/${movieId}/comments`, { comment: "   " })).status).toBe(422);
    expect((await a.client.post(`/api/movies/${movieId}/comments`, { comment: "x".repeat(1001) })).status).toBe(422);
    expect((await a.client.post("/api/comments", { comment: "hi", movie_id: "00000000-0000-4000-8000-000000000000" })).status).toBe(422);
    expect((await new Client().post("/api/comments", { comment: "hi", movie_id: movieId })).status).toBe(401);
  });
});

describe("anything else (A6)", () => {
  it("unknown routes are 404, wrong methods 405 with Allow", async () => {
    const c = new Client();
    expect((await c.get("/api/does/not/exist")).status).toBe(404);
    const r = await c.del("/api/movies", { origin: null });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toContain("GET");
    const r2 = await c.req("PUT", "/api/comments", { origin: null });
    expect(r2.status).toBe(405);
  });

  it("library and streaming require authentication", async () => {
    const c = new Client();
    expect((await c.get("/api/library")).status).toBe(401);
    expect((await c.get("/api/movies/00000000-0000-4000-8000-000000000000/stream")).status).toBe(401);
    expect((await c.req("POST", "/api/movies/00000000-0000-4000-8000-000000000000/play", { origin: null })).status).toBe(401);
  });
});

describe("library (L3, L4, L8, L9)", () => {
  it("pages with a cursor, sorts by name after a search, filters and rejects bad params", async () => {
    const u = await newUser();
    const first = await u.client.get("/api/library");
    expect(first.status).toBe(200);
    expect(first.body.items.length).toBeGreaterThan(0);
    if (first.body.next_cursor) {
      const second = await u.client.get(`/api/library?cursor=${first.body.next_cursor}`);
      const ids = new Set(first.body.items.map((i: { id: string }) => i.id));
      expect(second.body.items.some((i: { id: string }) => ids.has(i.id))).toBe(false);
    }
    const s = await u.client.get("/api/library?q=charlie");
    const titles = s.body.items.map((i: { title: string }) => i.title.toLowerCase());
    expect([...titles].sort((a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(titles);

    const f = await u.client.get("/api/library?yearTo=1925&sort=year&order=asc");
    const years = f.body.items.map((i: { year: number }) => i.year);
    expect(years.every((y: number) => y <= 1925)).toBe(true);
    expect([...years].sort((a, b) => a - b)).toEqual(years);

    expect((await u.client.get("/api/library?sort=title;DROP TABLE users")).status).toBe(422);
    expect((await u.client.get("/api/library?q=%27%20OR%201%3D1--")).body.items).toEqual([]);
  });

  it("marks watched movies", async () => {
    const u = await newUser();
    const id = await anyMovieId(u.client);
    expect((await u.client.put(`/api/movies/${id}/watched`)).status).toBe(204);
    const r = await u.client.get("/api/library?sort=popularity&order=desc");
    const item = r.body.items.find((i: { id: string }) => i.id === id);
    expect(item?.watched).toBe(true);
  });
});
