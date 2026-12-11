// Sign-in. Four ways in, one interface:
//  - cognito: Amazon Cognito user pool, SRP sign-in (the password never leaves the browser), tokens in sessionStorage
//  - dev:     the local dev server's stand-in issuer (scripts/dev_server.py), same token shape
//  - demo:    "Demo shuru karein" judge session (signed, 2 hours), sent as x-zariya-key
//  - key:     an access key (demo links, automation)
import { CognitoAuth, sessionStorageAdapter } from "amazon-cognito-identity-js";

export type AuthConfig = { mode: "cognito"; region: string; user_pool_id: string; client_id: string } | { mode: "dev" } | { mode: "off" };
type Stored = { kind: "cognito" } | { kind: "dev"; token: string; exp: number } | { kind: "key"; key: string; label?: string };

const KEY = "zariya.session";
let cfg: AuthConfig | null = null;
let pool: CognitoAuth | null = null;
let cognitoSignedIn = false;

export async function loadAuthConfig(): Promise<AuthConfig> {
  if (cfg) return cfg;
  try {
    const r = await fetch("/api/auth/config");
    cfg = r.ok ? await r.json() : { mode: "off" };
  } catch {
    cfg = { mode: "off" };
  }
  const c = cfg!;
  if (c.mode === "cognito") {
    // SRP sign-in (the password never leaves the browser); tokens live in sessionStorage and refresh themselves
    pool = new CognitoAuth({ userPoolId: c.user_pool_id, clientId: c.client_id, tokenStorage: sessionStorageAdapter });
    if (stored()?.kind === "cognito") {
      cognitoSignedIn = !!(await pool.fetchAuthSession().catch(() => ({ tokens: undefined }))).tokens;
    }
  }
  return c;
}

function stored(): Stored | null {
  try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; }
}
function save(s: Stored | null) {
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
  else sessionStorage.removeItem(KEY);
}

export function hasSession(): boolean {
  const s = stored();
  if (!s) return false;
  if (s.kind === "dev") return s.exp * 1000 > Date.now();
  if (s.kind === "cognito") return cognitoSignedIn;
  return true;
}

export function sessionKind(): Stored["kind"] | null { return stored()?.kind ?? null; }

/** Headers for one API call. Cognito sessions refresh themselves here when the ID token is near expiry. */
export async function authHeaders(): Promise<Record<string, string>> {
  const s = stored();
  if (!s) return {};
  if (s.kind === "key") return { "x-zariya-key": s.key };
  if (s.kind === "dev") return { authorization: `Bearer ${s.token}` };
  const session = await pool?.fetchAuthSession().catch(() => null);
  const id = session?.tokens?.idToken?.toString();
  return id ? { authorization: `Bearer ${id}` } : {};
}

export function useKey(key: string, label?: string) { save({ kind: "key", key, label }); }

export function signOut() {
  if (stored()?.kind === "cognito") { pool?.signOut().catch(() => {}); cognitoSignedIn = false; }
  save(null);
  sessionStorage.removeItem("zariya.tenant");
}

// ---------------------------------------------------------------- account flows
export async function signIn(email: string, password: string): Promise<"ok" | "confirm"> {
  const c = await loadAuthConfig();
  email = email.trim().toLowerCase();
  if (c.mode === "dev") {
    const r = await fetch("/api/auth/dev/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "sign-in failed");
    const exp = JSON.parse(atob(d.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp;
    save({ kind: "dev", token: d.id_token, exp });
    return "ok";
  }
  if (c.mode !== "cognito" || !pool) throw new Error("Sign-in is not switched on for this app yet. Use the demo or an access key.");
  try {
    if (stored()?.kind === "cognito" || cognitoSignedIn) await pool.signOut().catch(() => {});
    const out = await pool.signIn({ username: email, password });
    if (out.isSignedIn) { save({ kind: "cognito" }); cognitoSignedIn = true; return "ok"; }
    if (out.nextStep.signInStep === "CONFIRM_SIGN_UP") return "confirm";
    throw new Error(out.nextStep.signInStep === "RESET_PASSWORD" ? "Reset your password with \"Forgot password\"." : "This sign-in step is not supported yet.");
  } catch (e: any) { throw new Error(friendly(e)); }
}

export async function signUp(email: string, password: string, name: string): Promise<"confirm" | "ok"> {
  const c = await loadAuthConfig();
  if (c.mode === "dev") return signIn(email, password);
  if (!pool) throw new Error("Sign-up is not switched on for this app yet.");
  try {
    const out = await pool.signUp({ username: email.trim().toLowerCase(), password, options: { userAttributes: { email: email.trim().toLowerCase(), name: name.trim() } } });
    return out.isSignUpComplete ? "ok" : "confirm";
  } catch (e: any) { throw new Error(friendly(e)); }
}

async function call<T>(fn: (p: CognitoAuth) => Promise<T>): Promise<T> {
  await loadAuthConfig();
  if (!pool) throw new Error("Accounts are not switched on for this app yet.");
  try { return await fn(pool); } catch (e: any) { throw new Error(friendly(e)); }
}
const u = (email: string) => email.trim().toLowerCase();

export const confirmSignUp = (email: string, code: string) => call((p) => p.confirmSignUp({ username: u(email), confirmationCode: code.trim() })).then(() => {});
export const resendCode = (email: string) => call((p) => p.resendSignUpCode({ username: u(email) })).then(() => {});
export const forgotPassword = (email: string) => call((p) => p.resetPassword({ username: u(email) })).then(() => {});
export const confirmPassword = (email: string, code: string, password: string) =>
  call((p) => p.confirmResetPassword({ username: u(email), confirmationCode: code.trim(), newPassword: password }));

function friendly(e: { code?: string; name?: string; message?: string } | undefined): string {
  if (e instanceof Error && !e.name.endsWith("Exception") && !e.name.includes("Cognito")) return e.message;
  const code = e?.code || e?.name || "";
  return ({
    NotAuthorizedException: "Email or password is wrong.",
    UserNotFoundException: "Email or password is wrong.",
    UsernameExistsException: "An account with this email already exists. Sign in instead.",
    CodeMismatchException: "That code is wrong. Check the latest email.",
    ExpiredCodeException: "That code has expired. Send a new one.",
    InvalidPasswordException: "Password needs at least 10 characters, with a number and a lowercase letter.",
    LimitExceededException: "Too many tries. Wait a few minutes and try again.",
    TooManyRequestsException: "Too many tries. Wait a few minutes and try again.",
    NetworkError: "Could not reach the sign-in service. Check the internet.",
  } as Record<string, string>)[code] || e?.message || "Something went wrong.";
}
