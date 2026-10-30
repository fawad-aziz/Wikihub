// M11: edge-safe auth helpers (no node:crypto, no Buffer). These run in the
// Edge middleware, which has no access to Node builtins; the crypto-dependent
// token signing/reading lives in auth.ts (server only) and re-exports this file.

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
const SESSION_MAX_AGE_SEC = 8 * 3600;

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

/** Decides whether a request may proceed or must be sent to sign-in. */
export function authGate(url: URL, hasSession: boolean, devRole: Role | null): "allow" | "signin" {
  if (url.pathname.startsWith("/api/auth/")) return "allow";
  if (hasSession || devRole !== null) return "allow";
  return "signin";
}

export function signinUrl(pathnameAndSearch: string): string {
  return `/api/auth/signin?callbackUrl=${encodeURIComponent(pathnameAndSearch)}`;
}
