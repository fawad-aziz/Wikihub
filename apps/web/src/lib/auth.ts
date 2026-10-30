// M11: Entra sign-in and roles (server). The edge-safe helpers live in
// auth-edge.ts so the Edge middleware can import them without Node builtins;
// this module re-exports those and adds the node:crypto token signing/reading
// (stateless HMAC-SHA256 session and OAuth-state tokens).
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SessionUser } from "./auth-edge";

export * from "./auth-edge";

const SESSION_TTL_MS = 8 * 3600 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;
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
