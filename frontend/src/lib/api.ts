import { authHeaders, signOut } from "./auth";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export function activeTenant(): string { return sessionStorage.getItem("zariya.tenant") || ""; }
export function setActiveTenant(t: string) { if (t) sessionStorage.setItem("zariya.tenant", t); else sessionStorage.removeItem("zariya.tenant"); }

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) { onUnauthorized = fn; }

/** Every call goes to the same origin (/api is proxied to API Gateway by Amplify). Numbers shown come from here. */
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...(await authHeaders()) };
  if (body !== undefined) headers["content-type"] = "application/json";
  const t = activeTenant();
  if (t) headers["x-zariya-tenant"] = t;
  let r: Response;
  try {
    r = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError("No connection to Zariya. Check the internet and try again.", 0);
  }
  const data = await r.json().catch(() => ({ error: `Unexpected response (${r.status})` }));
  if (r.status === 401) {
    signOut();
    onUnauthorized();
    throw new ApiError(data.error || "Please sign in again.", 401);
  }
  if (!r.ok) throw new ApiError(data.error || `Request failed (${r.status})`, r.status);
  return data as T;
}

/** Upload a file the browser picked: presigned S3 PUT in AWS, the dev server locally. Returns the tenant-scoped key. */
export async function uploadFile(f: File): Promise<string> {
  const u = await api<{ key: string; url: string; headers: Record<string, string> }>("POST", "/api/uploads", { filename: f.name });
  const r = await fetch(u.url, { method: "PUT", headers: u.headers, body: f });
  if (!r.ok) throw new ApiError(`Upload failed (${r.status})`, r.status);
  return u.key;
}
