// @vitest-environment node
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { POST } from "../src/app/api/pages/route";
import { signSession } from "../src/lib/auth";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const SECRET = "unit-test-session-secret";
const GROUPS = {
  reader: "g-00000000-0000-0000-0000-000000000001",
  contributor: "g-00000000-0000-0000-0000-000000000002",
};

let repoDir: string;
let baseSha: string;

function git(dir: string, args: string[]): void {
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

function cookie(groups: string[]): string {
  const token = signSession({ userId: "test-user", name: "Test User", groups }, SECRET);
  return `wikihub_session=${token}`;
}

async function callPost(opts: {
  cookie?: string;
  body?: unknown;
  contentType?: string;
}): Promise<NextResponse> {
  const headers: Record<string, string> = {
    "content-type": opts.contentType ?? "application/json",
  };
  if (opts.cookie) headers.cookie = opts.cookie;
  const req = new NextRequest("http://localhost:3000/api/pages", {
    method: "POST",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return POST(req);
}

beforeAll(async () => {
  repoDir = mkdtempSync(path.join(tmpdir(), "wikihub-web-"));
  cpSync(fixtureDir, repoDir, { recursive: true });
  git(repoDir, ["init", "-b", "main"]);
  git(repoDir, ["add", "-A"]);
  git(repoDir, [
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "seed",
  ]);
  delete process.env.WIKIHUB_GITHUB_REPOS;
  delete process.env.WIKIHUB_LOCAL_REPOS;
  process.env.WIKIHUB_REPO = repoDir;
  process.env.WIKIHUB_SESSION_SECRET = SECRET;
  baseSha = (await new LocalFsStore(repoDir).readFile("Home.md")).sha;
});

afterAll(() => {
  delete process.env.WIKIHUB_REPO;
  delete process.env.WIKIHUB_SESSION_SECRET;
  if (repoDir) rmSync(repoDir, { recursive: true, force: true });
});

describe("POST /api/pages", () => {
  it("returns 401 when there is no session", async () => {
    const res = await callPost({ body: { ref: "Home", content: "# x", ifSha: baseSha } });
    expect(res.status).toBe(401);
  });

  it("returns 415 for a non-JSON content type", async () => {
    const res = await callPost({
      cookie: cookie([GROUPS.contributor!]),
      body: "raw text",
      contentType: "text/plain",
    });
    expect(res.status).toBe(415);
  });

  it("returns 403 for a reader (writing requires contributor)", async () => {
    const res = await callPost({
      cookie: cookie([GROUPS.reader!]),
      body: { ref: "Home", content: "# x", ifSha: baseSha },
    });
    expect(res.status).toBe(403);
  });

  it("returns 400 when required fields are missing", async () => {
    const res = await callPost({ cookie: cookie([GROUPS.contributor!]), body: { ref: "Home" } });
    expect(res.status).toBe(400);
  });

  it("updates a page for a contributor and reports the new blob sha", async () => {
    const nextContent = "# Home\n\nUpdated by the M11 write route.\n";
    const res = await callPost({
      cookie: cookie([GROUPS.contributor!]),
      body: { ref: "Home", content: nextContent, ifSha: baseSha },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { path: string; sha: string; commit: string | null };
    expect(data.path).toBe("Home");
    expect(data.sha).toMatch(/^[0-9a-f]{40}$/);
    const after = await new LocalFsStore(repoDir).readFile("Home.md");
    expect(after.sha).toBe(data.sha);
    expect(after.content).toBe(nextContent);
  });

  it("returns 409 with the current sha when the base sha is stale", async () => {
    const res = await callPost({
      cookie: cookie([GROUPS.contributor!]),
      body: { ref: "Home", content: "# stale", ifSha: "0".repeat(40) },
    });
    expect(res.status).toBe(409);
    const data = (await res.json()) as { currentSha: string };
    expect(data.currentSha).toMatch(/^[0-9a-f]{40}$/);
  });
});
