import { ApiError } from "@/lib/api";

const BASE = "/api/duels";

interface DuelRequestOptions {
  method?: string;
  token?: string | null;
  invite?: string | null;
  body?: unknown;
}

async function duelRequest<T>(path: string, options: DuelRequestOptions = {}): Promise<T | null> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers["X-Duel-Token"] = options.token;
  if (options.invite) headers["X-Duel-Invite"] = options.invite;
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body);
  }
  if (response.status === 204) return null;
  return response.json() as Promise<T>;
}

export const duelGet = <T>(path: string, token?: string | null) => duelRequest<T>(path, { token });
export const duelPost = <T>(path: string, body?: unknown, token?: string | null) =>
  duelRequest<T>(path, { method: "POST", body, token });
export const duelPatch = <T>(path: string, body: unknown, token?: string | null) =>
  duelRequest<T>(path, { method: "PATCH", body, token });
export const duelDelete = <T>(path: string, token?: string | null) =>
  duelRequest<T>(path, { method: "DELETE", token });
export const duelClaim = <T>(path: string, invite: string) =>
  duelRequest<T>(path, { method: "POST", body: null, invite });
