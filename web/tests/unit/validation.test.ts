import { describe, expect, it } from "vitest";
import { isPrivateAddress } from "@/lib/security/ip";
import { normalizeGenres } from "@/lib/sources/genres";
import { isDenied, licenseOk } from "@/lib/sources/legal";
import { librarySchema, registerSchema, safeNextPath, userPatchSchema } from "@/lib/validation";

describe("validation schemas", () => {
  it("accepts a valid registration", () => {
    expect(registerSchema.safeParse({ email: "a@b.co", username: "alice_1", first_name: "Élodie", last_name: "O'Neil-Smith", password: "abcd1234X" }).success).toBe(true);
  });

  it("rejects HTML in names and odd usernames", () => {
    expect(registerSchema.safeParse({ email: "a@b.co", username: "al ice", first_name: "<img>", last_name: "x", password: "abcd1234X" }).success).toBe(false);
  });

  it("refuses unknown keys on profile updates (no mass assignment)", () => {
    expect(userPatchSchema.safeParse({ is_admin: true }).success).toBe(false);
  });

  it("whitelists sort columns", () => {
    expect(librarySchema.safeParse({ sort: "rating" }).success).toBe(true);
    expect(librarySchema.safeParse({ sort: "id; DROP TABLE users" }).success).toBe(false);
  });
});

describe("SSRF address filter", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])(
    "blocks %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(["8.8.8.8", "207.241.224.2", "2606:4700::1111"])("allows %s", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("legal filter", () => {
  it("needs an explicit license and a plausible public-domain year", () => {
    expect(licenseOk("http://creativecommons.org/licenses/publicdomain/", 1940)).toBe(true);
    expect(licenseOk("http://creativecommons.org/publicdomain/zero/1.0/", 2011)).toBe(false);
    expect(licenseOk("https://creativecommons.org/licenses/by-sa/3.0/", 2005)).toBe(true);
    expect(licenseOk(null, 1920)).toBe(false);
    expect(isDenied("x", "Dracula (1931)")).toBe(true);
  });

  it("maps source tags to genres", () => {
    expect(normalizeGenres(["comedy", "Sci-Fi", "unknown"])).toEqual(["Comedy", "Science Fiction"]);
    expect(normalizeGenres("Drama; Horror")).toEqual(["Drama", "Horror"]);
  });
});

describe("post-login redirect", () => {
  it("keeps local paths and refuses anything that leaves the site", () => {
    expect(safeNextPath("/movies/abc-1")).toBe("/movies/abc-1");
    for (const bad of ["//evil", "/\\evil", "https://evil.com", "javascript:alert(1)", "/a?b", null, 42]) {
      expect(safeNextPath(bad)).toBe("/library");
    }
  });
});
