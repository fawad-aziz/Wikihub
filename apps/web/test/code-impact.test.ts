// @vitest-environment node
// M32: OpenAPI and code linking (IA-11). A pull request in a configured code
// repo that changes a watched OpenAPI spec runs the same impact pipeline as
// wiki PRs: the spec is parsed and diffed, the changed entities are matched
// against the wiki index, and one marked comment is posted on the CODE PR.
// Unparseable specs are reported in the comment, never ignored.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildIndex, createSqliteIndex } from "@wikihub/impact";
import { GitHubStore } from "@wikihub/storage";
import { makeFakeStore } from "../../../packages/storage/test/github-fake";
import { POST } from "../src/app/api/webhooks/github/route";
import { codeRepoFor, makeCodeStore, runCodePrImpact } from "../src/lib/codeImpact";
import { getStore } from "../src/lib/store";
import { resetLog, setLogSink } from "../src/lib/log";
import { ResilientStore } from "../src/lib/resilient";

vi.mock("../src/lib/store", () => ({ getStore: vi.fn() }));
vi.mock("../src/lib/codeImpact", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/codeImpact")>();
  return { ...original, makeCodeStore: vi.fn() };
});

const here = fileURLToPath(import.meta.url);
const specFixture = (name: string) =>
  readFileSync(join(here, "..", "..", "..", "..", "fixtures", "openapi", name), "utf8");
const ORDERS = specFixture("orders.yaml");
const NO_LIMIT = specFixture("orders-no-limit.yaml");
const BROKEN = specFixture("broken.yaml");

const SECRET = "webhook-test-secret";
const AUTHOR = { name: "Spec Author", email: "spec@example.com" };
const API_PAGE =
  "# API Reference\n\nThe `GET /v1/orders/{id}` endpoint accepts a `limit` query parameter.\nWhen the client is throttled the API answers `E429`.\n";
const CONFIG = JSON.stringify({
  roles: {},
  codeRepos: [{ repo: "acme/orders-service", specPaths: ["openapi/orders.yaml"] }],
});
const CODE_REPO = { repo: "acme/orders-service", specPaths: ["openapi/orders.yaml"] };

function signature(body: string, secret: string = SECRET): string {
  return "sha256=" + createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

function pullRequest(body: string): NextRequest {
  return new NextRequest("http://localhost/api/webhooks/github", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": "pull_request",
      "x-hub-signature-256": signature(body),
    },
    body,
  });
}

/** Builds a head commit replacing the spec file with `content` (full snapshot). */
async function specHead(code: ReturnType<typeof makeFakeStore>, content: string) {
  const codeStore = new GitHubStore({ owner: "acme", repo: "orders-service", client: code.fake });
  const baseSha = await codeStore.head();
  const tree = await code.fake.git.createTree({
    owner: "acme",
    repo: "orders-service",
    tree: [
      {
        path: "openapi/orders.yaml",
        mode: "100644",
        type: "blob",
        sha: code.fake.putBlob(content),
      },
    ],
  });
  const head = await code.fake.git.createCommit({
    owner: "acme",
    repo: "orders-service",
    message: "spec change",
    tree: tree.data.sha,
    parents: [baseSha],
    author: AUTHOR,
  });
  return { codeStore, baseSha, headSha: head.data.sha };
}

describe("codeRepoFor", () => {
  const config = JSON.parse(CONFIG) as Record<string, unknown>;

  it("returns the configured entry for a matching full name", () => {
    expect(codeRepoFor(config, "acme/orders-service")).toEqual(CODE_REPO);
  });

  it("returns null for an unknown full name", () => {
    expect(codeRepoFor(config, "other/repo")).toBeNull();
  });

  it("returns null without a config or without codeRepos", () => {
    expect(codeRepoFor(null, "acme/orders-service")).toBeNull();
    expect(codeRepoFor({ roles: {} }, "acme/orders-service")).toBeNull();
  });
});

describe("runCodePrImpact", () => {
  it("comments the code PR when a spec parameter is removed", async () => {
    const wiki = makeFakeStore({
      "Api-Reference.md": API_PAGE,
      "Home.md": "# Home\n",
      "wikihub.config.json": CONFIG,
    });
    const code = makeFakeStore({ "openapi/orders.yaml": ORDERS });
    const wikiStore = new GitHubStore({ owner: "acme", repo: "wiki", client: wiki.fake });
    const { codeStore, baseSha, headSha } = await specHead(code, NO_LIMIT);
    const index = createSqliteIndex(":memory:");
    try {
      await buildIndex(index, wikiStore, "wiki");
      const result = await runCodePrImpact({
        codeStore,
        wikiStore,
        pr: { number: 7, draft: false, baseSha, headSha },
        codeRepo: CODE_REPO,
        index,
      });
      expect(result).toMatchObject({ status: "commented", items: 1, specErrors: [] });
      expect(code.fake.comments).toHaveLength(1);
      const body = code.fake.comments[0]!.body;
      expect(body).toContain("wikihub-code-impact:pr-7");
      expect(body).toContain("Api Reference");
      expect(body).toContain("limit");
      expect(body).toContain("apis: [GET /v1/orders/{id}]");
    } finally {
      index.close();
    }
  });

  it("reports an unparseable spec in the comment instead of ignoring it", async () => {
    const wiki = makeFakeStore({
      "Api-Reference.md": API_PAGE,
      "Home.md": "# Home\n",
      "wikihub.config.json": CONFIG,
    });
    const code = makeFakeStore({ "openapi/orders.yaml": ORDERS });
    const wikiStore = new GitHubStore({ owner: "acme", repo: "wiki", client: wiki.fake });
    const { codeStore, baseSha, headSha } = await specHead(code, BROKEN);
    const index = createSqliteIndex(":memory:");
    try {
      await buildIndex(index, wikiStore, "wiki");
      const result = await runCodePrImpact({
        codeStore,
        wikiStore,
        pr: { number: 7, draft: false, baseSha, headSha },
        codeRepo: CODE_REPO,
        index,
      });
      if (result.status !== "commented")
        throw new Error(`expected commented, got ${result.status}`);
      expect(result.specErrors).toHaveLength(1);
      expect(result.specErrors[0]!.file).toBe("openapi/orders.yaml");
      const body = code.fake.comments[0]!.body;
      expect(body).toContain("Spec parse errors");
      expect(body).toContain("openapi/orders.yaml");
    } finally {
      index.close();
    }
  });

  it("skips when no configured spec changed", async () => {
    const wiki = makeFakeStore({ "Home.md": "# Home\n", "wikihub.config.json": CONFIG });
    const code = makeFakeStore({ "openapi/orders.yaml": ORDERS });
    const codeStore = new GitHubStore({ owner: "acme", repo: "orders-service", client: code.fake });
    const sha = await codeStore.head();
    const result = await runCodePrImpact({
      codeStore,
      wikiStore: new GitHubStore({ owner: "acme", repo: "wiki", client: wiki.fake }),
      pr: { number: 8, draft: false, baseSha: sha, headSha: sha },
      codeRepo: CODE_REPO,
    });
    expect(result).toEqual({ status: "skipped", reason: "no_spec_changes" });
  });
});

describe("POST /api/webhooks/github routes code-repo PRs", () => {
  const logs: string[] = [];
  const events = () => logs.map((line) => JSON.parse(line) as { event: string });

  beforeEach(() => {
    logs.length = 0;
    resetLog();
    setLogSink((line) => logs.push(line));
    vi.stubEnv("WIKIHUB_WEBHOOK_SECRET", SECRET);
    vi.mocked(getStore).mockReset();
    vi.mocked(makeCodeStore).mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("posts the code impact comment on the code PR, not the wiki PR", async () => {
    const wiki = makeFakeStore({
      "Api-Reference.md": API_PAGE,
      "Home.md": "# Home\n",
      "wikihub.config.json": CONFIG,
    });
    const code = makeFakeStore({ "openapi/orders.yaml": ORDERS });
    const { codeStore, baseSha, headSha } = await specHead(code, NO_LIMIT);
    vi.mocked(getStore).mockResolvedValue(
      new ResilientStore(new GitHubStore({ owner: "acme", repo: "wiki", client: wiki.fake })),
    );
    vi.mocked(makeCodeStore).mockReturnValue(codeStore);
    const body = JSON.stringify({
      action: "opened",
      repository: { full_name: "acme/orders-service" },
      pull_request: { number: 7, draft: false, base: { sha: baseSha }, head: { sha: headSha } },
    });
    const res = await POST(pullRequest(body));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; codeImpact: { status: string } };
    expect(json.ok).toBe(true);
    expect(json.codeImpact.status).toBe("commented");
    expect(code.fake.comments).toHaveLength(1);
    expect(code.fake.comments[0]!.body).toContain("wikihub-code-impact:pr-7");
    expect(wiki.fake.comments).toHaveLength(0);
    expect(events().some((event) => event.event === "webhook.code_pull_request")).toBe(true);
  });

  it("falls back to the wiki PR flow for an unknown code repo", async () => {
    const wiki = makeFakeStore({ "Home.md": "# Home\n", "wikihub.config.json": CONFIG });
    vi.mocked(getStore).mockResolvedValue(
      new ResilientStore(new GitHubStore({ owner: "acme", repo: "wiki", client: wiki.fake })),
    );
    const body = JSON.stringify({
      action: "opened",
      repository: { full_name: "other/repo" },
      pull_request: { number: 9, draft: false, base: { sha: "base" }, head: { sha: "head" } },
    });
    const res = await POST(pullRequest(body));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; impact: { status: string; reason: string } };
    expect(json.ok).toBe(true);
    expect(json.impact.status).toBe("skipped");
    expect(json.impact.reason).toBe("no_wiki_pages");
  });
});
