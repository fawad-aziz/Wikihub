// M11: Entra sign-in and roles.
// Pure auth helpers for the web app (node:crypto only, no I/O). Sessions and
// OAuth state are stateless HMAC-SHA256 signed tokens. The edge middleware can
// only check for the cookie's presence (no node:crypto there); the server
// routes validate the token with readSession/readState.
import { createHmac, timingSafeEqual } from "node:crypto";

export type Role = "reader" | "contributor" | "admin";
export const ROLES: readonly Role[] = ["reader", "contributor", "admin"];

const RANK: Record<Role, number> = { reader: 1, contributor: 2, admin: 3 };

/** Identity carried in a session, mapped from Entra id_token claims. */
export interface SessionUser {
  userId: string;
  name: string;
  email?: string;
  groups: string[];
}

/** Role name -> Entra group object id, from wikihub.config.json or env. */
export type RoleTable = Partial<Record<Role, string>>;

export const SESSION_COOKIE = "wikihub_session";
const SESSION_TTL_MS = 8 * 3600 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_MAX_AGE_SEC = 8 * 3600;
/** Dev-only fallback so a local `pnpm dev` works without configuring secrets. */
const DEV_FALLBACK_SECRET = "wikihub-local-dev-only";

function b64url(data: string): string {
  return Buffer.from(data, "utf8").toString("base64url");
}

function fromB64url(data: string): string | null {
  try {
    return Buffer.from(data, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64url");
}

function sigMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Highest role whose configured group is present in the user's groups. */
export function roleFromGroups(groups: string[], table: RoleTable): Role | null {
  let best: Role | null = null;
  let bestRank = 0;
  for (const role of ROLES) {
    const group = table[role];
    if (group === undefined || !groups.includes(group)) continue;
    const rank = RANK[role];
    if (rank > bestRank) {
      bestRank = rank;
      best = role;
    }
  }
  return best;
}

/** Maps a signed-in user to their role, or null when unauthenticated. */
export function getRole(
  user: SessionUser | null,
  roles: RoleTable | null | undefined,
): Role | null {
  if (user === null) return null;
  return roleFromGroups(user.groups, roles ?? {});
}

export type RoleDecision =
  { ok: true; role: Role } | { ok: false; status: 401 | 403; reason: string };

/** Server-side guard used by every write route (FR-10). */
export function requireRole(current: Role | null, min: Role): RoleDecision {
  if (current === null) return { ok: false, status: 401, reason: "Sign-in required" };
  if (RANK[current] < RANK[min]) {
    return { ok: false, status: 403, reason: `This action requires the ${min} role` };
  }
  return { ok: true, role: current };
}

/** Local dev bypass role; always refused when NODE_ENV=production. */
export function devBypassRole(env: NodeJS.ProcessEnv): Role | null {
  if (env.NODE_ENV === "production") return null;
  const value = env.WIKIHUB_DEV_ROLE;
  if (value === undefined) return null;
  const role = value.toLowerCase();
  return role === "reader" || role === "contributor" || role === "admin" ? role : null;
}

export interface SessionCookieAttributes {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "strict";
  maxAge: number;
}

export function sessionCookieAttributes(env: NodeJS.ProcessEnv): SessionCookieAttributes {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

export function sessionCookieHeader(value: string, env: NodeJS.ProcessEnv): string {
  const attrs = sessionCookieAttributes(env);
  let header = `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${attrs.maxAge}; HttpOnly`;
  if (attrs.secure) header += "; Secure";
  return `${header}; SameSite=Strict`;
}

/** Reads the session cookie from a cookie header (plain object or Headers). */
export function sessionTokenFrom(headers: Record<string, string> | Headers): string | null {
  const raw =
    typeof (headers as Headers).get === "function"
      ? (headers as Headers).get("cookie")
      : (headers as Record<string, string>)["cookie"];
  if (raw === undefined || raw === null || raw === "") return null;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
  }
  return null;
}

export function signSession(user: SessionUser, secret: string, nowMs = Date.now()): string {
  const payload: Record<string, unknown> = {
    u: user.userId,
    n: user.name,
    g: user.groups,
    exp: nowMs + SESSION_TTL_MS,
  };
  if (user.email !== undefined) payload.e = user.email;
  const encoded = b64url(JSON.stringify(payload));
  return `${encoded}.${sign(encoded, secret)}`;
}

export function readSession(token: string, secret: string, nowMs = Date.now()): SessionUser | null {
  const dot = token.indexOf(".");
  if (dot === -1) return null;
  const body = token.slice(0, dot);
  if (!sigMatches(token.slice(dot + 1), sign(body, secret))) return null;
  const json = fromB64url(body);
  if (json === null) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof payload.u !== "string" || typeof payload.n !== "string") return null;
  if (!Array.isArray(payload.g) || !payload.g.every((g) => typeof g === "string")) return null;
  if (typeof payload.exp !== "number" || nowMs > payload.exp) return null;
  const user: SessionUser = {
    userId: payload.u,
    name: payload.n,
    groups: payload.g as string[],
  };
  if (typeof payload.e === "string") user.email = payload.e;
  return user;
}

export function signState(returnTo: string, secret: string, nowMs = Date.now()): string {
  const encoded = b64url(JSON.stringify({ r: returnTo, exp: nowMs + STATE_TTL_MS }));
  return `${encoded}.${sign(encoded, secret)}`;
}

export function readState(state: string, secret: string, nowMs = Date.now()): string | null {
  const dot = state.indexOf(".");
  if (dot === -1) return null;
  const body = state.slice(0, dot);
  if (!sigMatches(state.slice(dot + 1), sign(body, secret))) return null;
  const json = fromB64url(body);
  if (json === null) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof payload.r !== "string" || typeof payload.exp !== "number") return null;
  if (nowMs > payload.exp) return null;
  return payload.r;
}

/** Secret for signing tokens; empty in production when unset (route returns 503). */
export function sessionSecret(env: NodeJS.ProcessEnv): string {
  if (env.WIKIHUB_SESSION_SECRET) return env.WIKIHUB_SESSION_SECRET;
  if (env.NODE_ENV === "production") return "";
  return DEV_FALLBACK_SECRET;
}

/** Decides whether a request may proceed or must be sent to sign-in. */
export function authGate(url: URL, hasSession: boolean, devRole: Role | null): "allow" | "signin" {
  if (url.pathname.startsWith("/api/auth/")) return "allow";
  if (hasSession || devRole !== null) return "allow";
  return "signin";
}

export function signinUrl(pathnameAndSearch: string): string {
  return `/api/auth/signin?callbackUrl=${encodeURIComponent(pathnameAndSearch)}`;
}
