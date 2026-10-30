// @vitest-environment node
// M19: FR-23 - old ADO ?pageId= and _wiki URLs land on the right page.
// GET /r reads redirects.json from the wiki store and 302-redirects.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "../src/app/r/route";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");

let repoDir = "";

function git(dir: string, args: string[]): void {
  execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
}

beforeAll(() => {
  repoDir = mkdtempSync(path.join(tmpdir(), "wikihub-r-"));
  cpSync(fixtureDir, repoDir, { recursive: true });
  writeFileSync(
    path.join(repoDir, "redirects.json"),
    JSON.stringify({ "101": "Old-Notes", "202": "/wiki/Setup-Guide/Windows" }),
  );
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
});

afterAll(() => {
  delete process.env.WIKIHUB_REPO;
  if (repoDir) rmSync(repoDir, { recursive: true, force: true });
});

function get(query: string) {
  return GET(new NextRequest(`http://localhost:3000/r${query}`));
}

describe("GET /r (redirects.json, FR-23)", () => {
  it("302-redirects a known pageId to /wiki/<path>", async () => {
    const res = await get("?pageId=101");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:3000/wiki/Old-Notes");
  });

  it("normalizes /wiki/-prefixed redirect values", async () => {
    const res = await get("?pageId=202");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:3000/wiki/Setup-Guide/Windows");
  });

  it("accepts a full old ADO url via ?url=", async () => {
    const url = "https://dev.azure.com/acme/contoso/_wiki/wikis/Contoso.wiki?pageId=101";
    const res = await get(`?url=${encodeURIComponent(url)}`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:3000/wiki/Old-Notes");
  });

  it("returns 404 for an unknown pageId", async () => {
    expect((await get("?pageId=999")).status).toBe(404);
  });

  it("returns 400 when no pageId can be extracted", async () => {
    expect((await get("")).status).toBe(400);
  });
});
