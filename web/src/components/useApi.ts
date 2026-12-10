"use client";

export type ApiResult<T> = { ok: true; data: T; status: number } | { ok: false; status: number; message: string; fields: Record<string, string> };

/** Small fetch wrapper: JSON in/out, normalised error shape from our API. */
export async function api<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<ApiResult<T>> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set("Accept", "application/json");
  if (json !== undefined) headers.set("Content-Type", "application/json");
  let res: Response;
  let text: string;
  try {
    // Both steps can be aborted by a navigation (Firefox rejects pending fetches on unload).
    res = await fetch(url, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body });
    text = await res.text();
  } catch {
    return { ok: false, status: 0, message: "network", fields: {} };
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.ok) return { ok: true, data: data as T, status: res.status };
  const err = (data as { error?: { message?: string; fields?: Record<string, string> } } | null)?.error;
  return { ok: false, status: res.status, message: err?.message ?? "error", fields: err?.fields ?? {} };
}
