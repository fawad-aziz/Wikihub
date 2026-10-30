// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { config, middleware } from "../src/middleware";

// NODE_ENV is declared read-only on NodeJS.ProcessEnv, so mutate through a
// plain record to exercise the production path.
const env = process.env as unknown as Record<string, string | undefined>;

function request(path: string, withSession = false): NextRequest {
  const req = new NextRequest(new URL(path, "http://localhost:3000"));
  if (withSession) req.cookies.set("wikihub_session", "session-token");
  return req;
}

let savedNodeEnv: string | undefined;

beforeEach(() => {
  savedNodeEnv = env.NODE_ENV;
  delete env.WIKIHUB_DEV_ROLE;
});

afterEach(() => {
  delete env.WIKIHUB_DEV_ROLE;
  if (savedNodeEnv !== undefined) env.NODE_ENV = savedNodeEnv;
});

describe("middleware", () => {
  it("redirects an unauthenticated page request to sign-in", () => {
    const res = middleware(request("/wiki/Home"));
    expect(res.headers.get("location")).toContain("/api/auth/signin?callbackUrl=%2Fwiki%2FHome");
  });

  it("allows a request that already has a session cookie", () => {
    expect(middleware(request("/wiki/Home", true)).headers.get("location")).toBeNull();
  });

  it("allows an unauthenticated request when a dev role is set in development", () => {
    env.WIKIHUB_DEV_ROLE = "reader";
    expect(middleware(request("/wiki/Home")).headers.get("location")).toBeNull();
  });

  it("never honours the dev role in production", () => {
    env.NODE_ENV = "production";
    env.WIKIHUB_DEV_ROLE = "admin";
    expect(middleware(request("/wiki/Home")).headers.get("location")).toContain("/api/auth/signin");
  });

  it("allows the sign-in endpoint without a session", () => {
    expect(middleware(request("/api/auth/signin")).headers.get("location")).toBeNull();
  });

  it("keeps the health probe out of the auth gate (container liveness)", () => {
    const pattern = config.matcher[0] as string;
    const matcher = new RegExp(pattern);
    expect(matcher.test("/healthz")).toBe(false);
    expect(matcher.test("/wiki/Home")).toBe(true);
  });
});
