import { describe, expect, it } from "vitest";
import { BASE, Client, MAILPIT, newUser, resetRateLimits, uniq } from "./helpers";

describe("registration (U1)", () => {
  it("creates an account, logs in, and stores a hashed password", async () => {
    const u = await newUser();
    expect(u.client.cookie).toMatch(/^ht_session=/);
    const me = await u.client.get(`/api/users/${u.id}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(u.email);
    expect(JSON.stringify(me.body)).not.toContain(u.password);
  });

  it("validates every field (422 with per-field messages)", async () => {
    const c = new Client();
    const r = await c.post("/api/auth/register", { email: "nope", username: "a", first_name: "", last_name: "<b>x</b>", password: "short" });
    expect(r.status).toBe(422);
    expect(Object.keys(r.body.error.fields).sort()).toEqual(["email", "first_name", "last_name", "password", "username"]);
  });

  it("rejects weak and common passwords", async () => {
    const c = new Client();
    for (const password of ["abcdefgh", "12345678", "password1"]) {
      const r = await c.post("/api/auth/register", { email: `${uniq()}@example.com`, username: uniq("w"), first_name: "A", last_name: "B", password });
      expect(r.status).toBe(422);
      expect(r.body.error.fields.password).toBeTruthy();
    }
  });

  it("refuses duplicate username / email with 409", async () => {
    const u = await newUser();
    const r = await new Client().post("/api/auth/register", { email: u.email, username: u.username, first_name: "A", last_name: "B", password: "Another1pass" });
    expect(r.status).toBe(409);
    expect(r.body.error.fields).toHaveProperty("username");
    expect(r.body.error.fields).toHaveProperty("email");
  });

  it("rejects non-object bodies", async () => {
    const r = await fetch(`${BASE}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "[1,2" });
    expect(r.status).toBe(400);
  });
});

describe("login / logout (U3, U5)", () => {
  it("logs in by username and logs out in one request", async () => {
    const u = await newUser();
    const c = new Client();
    expect((await c.post("/api/auth/login", { username: u.username, password: "wrong-pass1" })).status).toBe(401);
    expect((await c.post("/api/auth/login", { username: u.username, password: u.password })).status).toBe(200);
    expect((await c.get("/api/users")).status).toBe(200);
    const out = await c.req("POST", "/api/auth/logout", { headers: { Accept: "text/html" } });
    expect(out.status).toBe(303); // the header's one-click form
    expect(out.headers.get("location")).toMatch(/\/login$/);
    expect((await c.get("/api/users")).status).toBe(401);
    await c.post("/api/auth/login", { username: u.username, password: u.password });
    expect((await c.req("POST", "/api/auth/logout")).status).toBe(204); // API clients
  });

  it("does not reveal whether a username exists", async () => {
    const c = new Client();
    const a = await c.post("/api/auth/login", { username: uniq("ghost"), password: "Whatever1" });
    expect(a.status).toBe(401);
    expect(a.body.error.message).toBe("Wrong username or password");
  });

  it("rate-limits password guessing per account (429)", async () => {
    const u = await newUser();
    const c = new Client();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await c.post("/api/auth/login", { username: u.username, password: `Wrong${i}pass` })).status);
    expect(codes).toContain(429);
    await resetRateLimits("login");
  });

  it("is not injectable", async () => {
    const c = new Client();
    const r = await c.post("/api/auth/login", { username: "' OR '1'='1' --", password: "' OR '1'='1" });
    expect(r.status).toBe(401);
  });
});

describe("password reset by email (U4)", () => {
  it("sends a link that works once and changes the password", async () => {
    const u = await newUser();
    const c = new Client();
    expect((await c.post("/api/auth/forgot", { email: u.email })).status).toBe(202);
    // Read the email from Mailpit.
    let token = "";
    for (let i = 0; i < 20 && !token; i++) {
      const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${u.email}`)}`)).json();
      const id = list.messages?.[0]?.ID;
      if (id) {
        const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
        token = /token=([A-Za-z0-9_-]+)/.exec(msg.Text)?.[1] ?? "";
      }
      if (!token) await new Promise((r) => setTimeout(r, 300));
    }
    expect(token).toHaveLength(43);
    expect((await c.post("/api/auth/reset", { token, password: "Brand1New!" })).status).toBe(204);
    expect((await c.post("/api/auth/reset", { token, password: "Brand2New!" })).status).toBe(422);
    expect((await c.post("/api/auth/login", { username: u.username, password: "Brand1New!" })).status).toBe(200);
    // the old session was revoked
    expect((await u.client.get("/api/users")).status).toBe(401);
  });

  it("answers the same for unknown addresses", async () => {
    const r = await new Client().post("/api/auth/forgot", { email: `${uniq()}@nowhere.test` });
    expect(r.status).toBe(202);
  });
});

describe("OAuth login (U2)", () => {
  it("starts the 42 and GitHub flows or explains they are not configured", async () => {
    for (const p of ["42", "github"]) {
      const r = await new Client().get(`/api/auth/${p}`);
      expect(r.status).toBe(303);
      const loc = r.headers.get("location") ?? "";
      expect(loc.includes("oauth_unavailable") || loc.startsWith(p === "42" ? "https://api.intra.42.fr/oauth/authorize" : "https://github.com/login/oauth/authorize")).toBe(true);
    }
  });

  it("rejects a callback with a forged state", async () => {
    const r = await new Client().get("/api/auth/github/callback?code=abc&state=forged");
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toContain("error=oauth_failed");
  });
});

describe("CSRF", () => {
  it("refuses cookie-authenticated changes from another origin", async () => {
    const u = await newUser();
    const r = await u.client.patch(`/api/users/${u.id}`, { first_name: "Hacked" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
    const login = await new Client().post("/api/auth/login", { username: u.username, password: u.password }, { origin: "https://evil.example" });
    expect(login.status).toBe(403);
  });
});
