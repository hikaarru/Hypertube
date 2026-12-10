import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isPrivateAddress } from "./ip";

export class SafeFetchError extends Error {}

/**
 * Fetch a user-supplied URL without SSRF: http(s) only, default ports, no credentials,
 * every resolved address must be public, and the check happens inside the socket's own
 * DNS lookup (so DNS rebinding cannot swap the address after validation). Redirects are
 * followed manually and re-validated. Body size and time are capped.
 */
export async function safeFetch(rawUrl: string, maxBytes: number, timeoutMs = 8000, redirects = 3): Promise<{ body: Buffer; type: string }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("invalid_url");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new SafeFetchError("invalid_url");
  if (url.port && !["80", "443"].includes(url.port)) throw new SafeFetchError("port_not_allowed");

  const guardedLookup: LookupFunction = (hostname, options, cb) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, "", 0);
      const list = addresses as unknown as LookupAddress[];
      if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
        return cb(new SafeFetchError("address_not_allowed") as NodeJS.ErrnoException, "", 0);
      }
      if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
      cb(null, list[0]!.address, list[0]!.family);
    });
  };

  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(
      url,
      { lookup: guardedLookup, timeout: timeoutMs, headers: { "User-Agent": "Hypertube/1.0", Accept: "image/*" } },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new SafeFetchError("too_many_redirects"));
          return resolve(safeFetch(new URL(res.headers.location, url).toString(), maxBytes, timeoutMs, redirects - 1));
        }
        if (status !== 200) {
          res.resume();
          return reject(new SafeFetchError(`http_${status}`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy(new SafeFetchError("too_large"));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ body: Buffer.concat(chunks), type: String(res.headers["content-type"] ?? "") }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new SafeFetchError("timeout")));
    req.on("error", (e) => reject(e instanceof SafeFetchError ? e : new SafeFetchError("fetch_failed")));
  });
}
