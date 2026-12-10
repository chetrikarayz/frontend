// Shared API client and admin session helpers.
//
// Every admin screen used to build URLs, read the token, set headers, parse
// JSON and handle 401s on its own, each slightly differently. Use apiFetch /
// apiJson instead so auth, URL encoding and error handling behave the same
// everywhere.

const rawApiUrl = process.env.NEXT_PUBLIC_API_URL;
if (!rawApiUrl && process.env.NODE_ENV === "production") {
  // A missing build-time variable used to silently point production at
  // http://localhost:5000.
  console.error("NEXT_PUBLIC_API_URL is not set; the admin portal cannot reach the backend.");
}
export const API_URL = (rawApiUrl || "http://localhost:5000").replace(/\/$/, "");

const TOKEN_KEY = "adminToken";
const LEGACY_ROLE_KEY = "adminRole";

export type Role = "admin" | "superadmin";

export interface Session {
  token: string;
  username: string;
  role: Role;
  expiresAt: number;
}

interface TokenPayload {
  username?: string;
  role?: string;
  exp?: number;
}

function decodePayload(token: string): TokenPayload | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json) as TokenPayload;
  } catch {
    return null;
  }
}

// The role shown in the UI is read from the token itself rather than from a
// separate, user-editable localStorage entry. The backend still enforces every
// permission; this only decides which buttons are shown.
export function sessionFromToken(token: string | null): Session | null {
  if (!token) return null;
  const payload = decodePayload(token);
  if (!payload?.exp || payload.exp * 1000 <= Date.now()) return null;
  const role: Role = payload.role === "superadmin" ? "superadmin" : "admin";
  return { token, username: payload.username || "", role, expiresAt: payload.exp * 1000 };
}

/** Returns the stored token if it is present and unexpired, otherwise null. */
export function readValidToken(): string | null {
  if (typeof window === "undefined") return null;
  const token = window.localStorage.getItem(TOKEN_KEY);
  return sessionFromToken(token) ? token : null;
}

const listeners = new Set<() => void>();

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === TOKEN_KEY) listener(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveSession(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.removeItem(LEGACY_ROLE_KEY);
  listeners.forEach(l => l());
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(LEGACY_ROLE_KEY);
  listeners.forEach(l => l());
}

function redirectToLogin() {
  if (typeof window !== "undefined" && window.location.pathname !== "/admin/login") {
    window.location.assign("/admin/login");
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** Error text suitable for showing to the user. */
export function errorMessage(err: unknown, fallback = "Request failed"): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof TypeError) return "Network error: the backend could not be reached";
  return fallback;
}

/** Builds a query string, encoding every value and skipping empty ones. */
export function query(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Encodes one URL path segment. */
export const seg = (value: string) => encodeURIComponent(value);

export interface ApiInit {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Token from POST /api/auth/verify-danger, for danger-zone actions. */
  dangerToken?: string;
}

/**
 * Authenticated fetch against the backend. A missing, expired or rejected
 * session clears the stored token and sends the user to the login page.
 */
export async function apiFetch(path: string, init: ApiInit = {}): Promise<Response> {
  const token = readValidToken();
  if (!token) {
    clearSession();
    redirectToLogin();
    throw new ApiError(401, "Your session has expired. Please sign in again.");
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.dangerToken) headers["X-Danger-Token"] = init.dangerToken;

  const res = await fetch(`${API_URL}${path}`, {
    method: init.method || "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal,
  });

  if (res.status === 401) {
    clearSession();
    redirectToLogin();
    throw new ApiError(401, "Your session has expired. Please sign in again.");
  }
  return res;
}

/** apiFetch + JSON parsing. Non-2xx responses throw ApiError with the server's message. */
export async function apiJson<T>(path: string, init: ApiInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: string }).error || `Request failed (HTTP ${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

/** Downloads an authenticated response as a file. */
export async function downloadFile(path: string, filename: string) {
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (data as { error?: string }).error || "Download failed");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Unauthenticated login call. Returns the token on success. */
export async function login(username: string, password: string): Promise<string> {
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    throw new ApiError(res.status, data.error || "Authentication failed");
  }
  return data.token as string;
}
