import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";

export type FieldErrors = Record<string, string>;

export function json(data: unknown, status = 200, headers?: HeadersInit): NextResponse {
  return NextResponse.json(data, { status, headers });
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

export function apiError(status: number, code: string, message?: string, fields?: FieldErrors): NextResponse {
  return NextResponse.json({ error: { code, message: message ?? code, ...(fields ? { fields } : {}) } }, { status });
}

export const unauthorized = () =>
  NextResponse.json(
    { error: { code: "unauthorized", message: "Authentication required" } },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="hypertube"' } },
  );
export const forbidden = () => apiError(403, "forbidden", "You cannot modify this resource");
export const notFound = () => apiError(404, "not_found", "Resource not found");
export const tooMany = () => apiError(429, "rate_limited", "Too many requests, try again later");

export function zodFields(err: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function invalid(err: z.ZodError): NextResponse {
  return apiError(422, "validation_failed", "Some fields are invalid", zodFields(err));
}

/** Parse a JSON (or urlencoded) body into a plain object. Returns null for unreadable bodies. */
export async function readBody(req: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return null;
  const type = req.headers.get("content-type") ?? "";
  try {
    const text = await req.text();
    if (text.length > maxBytes) return null;
    if (type.includes("application/x-www-form-urlencoded")) {
      return Object.fromEntries(new URLSearchParams(text));
    }
    if (!text) return {};
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const badBody = () => apiError(400, "invalid_body", "Body must be a JSON object");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim().slice(0, 64);
  return req.headers.get("x-real-ip")?.slice(0, 64) ?? "unknown";
}

/** 405 with the Allow header (RFC 9110 §15.5.6) for methods a resource does not support. */
export function methodNotAllowed(allowed: string[]) {
  const allow = [...allowed, "HEAD", "OPTIONS"].filter((v, i, a) => a.indexOf(v) === i).join(", ");
  return () =>
    NextResponse.json(
      { error: { code: "method_not_allowed", message: `Allowed: ${allow}` } },
      { status: 405, headers: { Allow: allow } },
    );
}
