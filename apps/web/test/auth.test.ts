// @vitest-environment node
import {
  ROLES,
  authGate,
  devBypassRole,
  getRole,
  readSession,
  readState,
  requireRole,
  roleFromGroups,
  sessionCookieAttributes,
  sessionCookieHeader,
  sessionSecret,
  sessionTokenFrom,
  signSession,
  signState,
  signinUrl,
} from "../src/lib/auth";
import { describe, expect, it } from "vitest";

const TABLE = {
  reader: "g-00000000-0000-0000-0000-000000000001",
  contributor: "g-00000000-0000-0000-0000-000000000002",
  admin: "g-00000000-0000-0000-0000-000000000003",
};

const SECRET = "unit-test-secret";

describe("roleFromGroups", () => {
  it("maps a single matching group to its role", () => {
    expect(roleFromGroups([TABLE.contributor!], TABLE)).toBe("contributor");
  });

  it("returns the highest-ranked role when the user has several groups", () => {
    expect(roleFromGroups([TABLE.reader!, TABLE.admin!], TABLE)).toBe("admin");
  });

  it("returns null when no group maps to a role", () => {
    expect(roleFromGroups(["g-unknown"], TABLE)).toBeNull();
    expect(roleFromGroups([], TABLE)).toBeNull();
  });

  it("only considers roles that have a configured group", () => {
    const partial = { reader: TABLE.reader! };
    expect(roleFromGroups([TABLE.reader!], partial)).toBe("reader");
    expect(roleFromGroups([TABLE.admin!], partial)).toBeNull();
  });
});

describe("getRole", () => {
  it("returns null for a null user", () => {
    expect(getRole(null, TABLE)).toBeNull();
  });

  it("returns null for a null role table", () => {
    expect(getRole({ userId: "u", name: "n", groups: [TABLE.admin!] }, null)).toBeNull();
  });

  it("maps the user's groups to the highest role", () => {
    expect(
      getRole({ userId: "u", name: "n", groups: [TABLE.reader!, TABLE.contributor!] }, TABLE),
    ).toBe("contributor");
  });
});

describe("requireRole", () => {
  it("allows a role that meets the minimum", () => {
    expect(requireRole("admin", "contributor")).toEqual({ ok: true, role: "admin" });
  });

  it("allows an equal role", () => {
    expect(requireRole("reader", "reader").ok).toBe(true);
  });

  it("rejects a lower role with 403", () => {
    expect(requireRole("reader", "contributor")).toMatchObject({ ok: false, status: 403 });
  });

  it("rejects a missing session with 401", () => {
    expect(requireRole(null, "reader")).toMatchObject({ ok: false, status: 401 });
  });
});

describe("devBypassRole", () => {
  it("returns the configured role in development", () => {
    expect(devBypassRole({ NODE_ENV: "development", WIKIHUB_DEV_ROLE: "admin" })).toBe("admin");
  });

  it("is refused when NODE_ENV is production, even if WIKIHUB_DEV_ROLE is set", () => {
    expect(devBypassRole({ NODE_ENV: "production", WIKIHUB_DEV_ROLE: "admin" })).toBeNull();
  });

  it("returns null for an unknown role", () => {
    expect(devBypassRole({ NODE_ENV: "development", WIKIHUB_DEV_ROLE: "superuser" })).toBeNull();
  });

  it("returns null when unset", () => {
    expect(devBypassRole({ NODE_ENV: "development" })).toBeNull();
  });
});

describe("role list", () => {
  it("exposes exactly reader, contributor and admin", () => {
    expect([...ROLES].sort()).toEqual(["admin", "contributor", "reader"]);
  });
});

describe("session cookie", () => {
  it("always sets httpOnly and SameSite=Strict", () => {
    expect(sessionCookieAttributes({ NODE_ENV: "development" })).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
    });
    expect(sessionCookieAttributes({ NODE_ENV: "production" })).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
    });
  });

  it("sets Secure only in production", () => {
    expect(sessionCookieAttributes({ NODE_ENV: "development" }).secure).toBe(false);
    expect(sessionCookieAttributes({ NODE_ENV: "production" }).secure).toBe(true);
  });

  it("builds a header with Path=/ and HttpOnly, adding Secure only in production", () => {
    const dev = sessionCookieHeader("TOK", { NODE_ENV: "development" });
    const prod = sessionCookieHeader("TOK", { NODE_ENV: "production" });
    expect(dev).toContain("wikihub_session=TOK");
    expect(dev).toContain("Path=/");
    expect(dev).toContain("HttpOnly");
    expect(dev).toContain("SameSite=Strict");
    expect(dev).not.toContain("Secure");
    expect(prod).toContain("Secure");
  });

  it("reads the token from a cookie header", () => {
    expect(sessionTokenFrom({ cookie: "a=b; wikihub_session=TOK; c=d" })).toBe("TOK");
    expect(sessionTokenFrom({ cookie: "a=b" })).toBeNull();
    expect(sessionTokenFrom({})).toBeNull();
  });
});

describe("session tokens", () => {
  const user = {
    userId: "user-1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    groups: [TABLE.admin!],
  };

  it("round-trips a signed session", () => {
    expect(readSession(signSession(user, SECRET), SECRET)).toEqual(user);
  });

  it("round-trips a session without an email", () => {
    const token = signSession({ userId: "u2", name: "Bob", groups: [] }, SECRET);
    expect(readSession(token, SECRET)).toEqual({ userId: "u2", name: "Bob", groups: [] });
  });

  it("rejects a token signed with a different secret", () => {
    const token = signSession(user, "another-secret");
    expect(readSession(token, SECRET, Date.now())).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const token = signSession(user, SECRET);
    const dot = token.indexOf(".");
    const tampered = `${token.slice(0, dot)}x.${token.slice(dot + 1)}`;
    expect(readSession(tampered, SECRET, Date.now())).toBeNull();
  });

  it("rejects an expired session", () => {
    const token = signSession(user, SECRET, 0);
    expect(readSession(token, SECRET, 8 * 3600 * 1000 + 1)).toBeNull();
    expect(readSession(token, SECRET, 8 * 3600 * 1000 - 1)).not.toBeNull();
  });
});

describe("state tokens", () => {
  it("round-trips a signed state", () => {
    const state = signState("/wiki/Home", SECRET);
    expect(readState(state, SECRET, Date.now())).toBe("/wiki/Home");
  });

  it("rejects a forged state", () => {
    const state = signState("/wiki/Home", "another-secret");
    expect(readState(state, SECRET, Date.now())).toBeNull();
  });

  it("rejects an expired state", () => {
    const state = signState("/wiki/Home", SECRET, 0);
    expect(readState(state, SECRET, 10 * 60 * 1000 + 1)).toBeNull();
  });
});

describe("authGate", () => {
  it("redirects unauthenticated page requests to sign-in", () => {
    expect(authGate(new URL("http://x/wiki/Home"), false, null)).toBe("signin");
  });

  it("allows a request that has a session", () => {
    expect(authGate(new URL("http://x/wiki/Home"), true, null)).toBe("allow");
  });

  it("allows a request that has a dev role", () => {
    expect(authGate(new URL("http://x/wiki/Home"), false, "reader")).toBe("allow");
  });

  it("always allows the auth endpoints", () => {
    expect(authGate(new URL("http://x/api/auth/signin"), false, null)).toBe("allow");
    expect(authGate(new URL("http://x/api/auth/callback"), false, null)).toBe("allow");
  });
});

describe("signinUrl", () => {
  it("encodes the return path as the callbackUrl", () => {
    expect(signinUrl("/wiki/Home")).toBe("/api/auth/signin?callbackUrl=%2Fwiki%2FHome");
  });
});

describe("sessionSecret", () => {
  it("returns the configured secret", () => {
    expect(sessionSecret({ NODE_ENV: "production", WIKIHUB_SESSION_SECRET: "abc" })).toBe("abc");
  });

  it("returns empty in production without a secret", () => {
    expect(sessionSecret({ NODE_ENV: "production" })).toBe("");
  });

  it("falls back to a non-empty secret outside production", () => {
    expect(sessionSecret({ NODE_ENV: "development" })).not.toBe("");
  });

  it("prefers the configured secret in development", () => {
    expect(sessionSecret({ NODE_ENV: "development", WIKIHUB_SESSION_SECRET: "xyz" })).toBe("xyz");
  });
});
