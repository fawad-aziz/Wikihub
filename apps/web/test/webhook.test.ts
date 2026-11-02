// @vitest-environment node
// M22: GitHub webhook - signature verification and cache invalidation (NF-08).
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubStore } from "@wikihub/storage";
import { makeFakeStore } from "../../../packages/storage/test/github-fake";
import { POST } from "../src/app/api/webhooks/github/route";
import { getStore } from "../src/lib/store";
import { resetLog, setLogSink } from "../src/lib/log";
import { searchWiki } from "../src/lib/search";
import { ResilientStore } from "../src/lib/resilient";

vi.mock("../src/lib/store", () => ({ getStore: vi.fn() }));

const SECRET = "webhook-test-secret";
const AUTHOR = { name: "Pusher", email: "pusher@example.com" };

function signature(body: string, secret: string = SECRET): string {
  return "sha256=" + createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

function push(
  body: string,
  opts: { signature?: string; event?: string; delivery?: string } = {},
): NextRequest {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-github-event": opts.event ?? "push",
  };
  if (opts.signature !== undefined) headers["x-hub-signature-256"] = opts.signature;
  if (opts.delivery !== undefined) headers["x-github-delivery"] = opts.delivery;
  return new NextRequest("http://localhost/api/webhooks/github", {
    method: "POST",
    headers,
    body,
  });
}

describe("POST /api/webhooks/github", () => {
  const logs: string[] = [];
  const events = () => logs.map((line) => JSON.parse(line) as { event: string; reason?: string });

  beforeEach(() => {
    logs.length = 0;
    resetLog();
    setLogSink((line) => logs.push(line));
    vi.stubEnv("WIKIHUB_WEBHOOK_SECRET", SECRET);
    vi.mocked(getStore).mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects a webhook with a bad signature (401)", async () => {
    const { store } = makeFakeStore({ "Home.md": "# Home" });
    vi.mocked(getStore).mockResolvedValue(store);
    const body = JSON.stringify({ ref: "refs/heads/main" });
    const res = await POST(push(body, { signature: signature(body, "someone-elses-secret") }));
    expect(res.status).toBe(401);
    const rejected = events().find((e) => e.event === "webhook.rejected");
    expect(rejected?.reason).toBe("bad_signature");
  });

  it("rejects a webhook without a signature (401)", async () => {
    const { store } = makeFakeStore({ "Home.md": "# Home" });
    vi.mocked(getStore).mockResolvedValue(store);
    const res = await POST(push(JSON.stringify({ ref: "refs/heads/main" })));
    expect(res.status).toBe(401);
  });

  it("answers 503 while the secret is not configured", async () => {
    vi.stubEnv("WIKIHUB_WEBHOOK_SECRET", "");
    const { store } = makeFakeStore({ "Home.md": "# Home" });
    vi.mocked(getStore).mockResolvedValue(store);
    const body = JSON.stringify({ ref: "refs/heads/main" });
    const res = await POST(push(body, { signature: signature(body) }));
    expect(res.status).toBe(503);
    const rejected = events().find((e) => e.event === "webhook.rejected");
    expect(rejected?.reason).toBe("not_configured");
  });

  it("answers ping with 200", async () => {
    const { store } = makeFakeStore({ "Home.md": "# Home" });
    vi.mocked(getStore).mockResolvedValue(store);
    const body = JSON.stringify({ zen: "Keep it simple." });
    const res = await POST(push(body, { signature: signature(body), event: "ping" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, ignored: false });
  });

  it("ignores non-push events without clearing caches", async () => {
    const made = makeFakeStore({ "Home.md": "# Home" });
    const clearCaches = vi.fn(() => made.store.clearCaches?.());
    const store = { ...made.store, clearCaches };
    vi.mocked(getStore).mockResolvedValue(store);
    const body = JSON.stringify({ issue: { number: 1 } });
    const res = await POST(push(body, { signature: signature(body), event: "issues" }));
    expect(res.status).toBe(200);
    expect(clearCaches).not.toHaveBeenCalled();
  });

  it("makes pushed content visible without a restart", async () => {
    const made = makeFakeStore({
      "Home.md": "# Home\nWelcome to the mini wiki.",
      "News.md": "release one ships today",
      "wikihub.config.json": JSON.stringify({ roles: {} }),
    });
    const resilient = new ResilientStore(made.store);
    vi.mocked(getStore).mockResolvedValue(resilient);

    const before = await resilient.readFile("News.md");
    expect(before.content).toBe("release one ships today");

    // A wiki author pushes a new version through a second raw store on the
    // same fake, exactly like a commit on the real branch.
    const pusher = new GitHubStore({ owner: "octo", repo: "wiki", client: made.fake });
    const v2 = "release two ships now";
    made.fake.putBlob(v2);
    await pusher.writeFiles({
      baseSha: await pusher.head(),
      writes: { "News.md": v2 },
      deletes: [],
      message: "Update News",
      author: AUTHOR,
    });

    const body = JSON.stringify({ ref: "refs/heads/main" });
    const res = await POST(push(body, { signature: signature(body), delivery: "delivery-1" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true });

    const after = await resilient.readFile("News.md");
    expect(after.content).toBe(v2);
    expect(after.sha).not.toBe(before.sha);

    const hits = await searchWiki(resilient, "release two");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.path).toBe("News");
  });

  it("runs the impact pipeline on a pull_request that changes wiki pages", async () => {
    const ORDERS_API = "# Orders API\n\n## Endpoint\n\n`GET /v1/orders/{id}` returns one order.\n";
    const BILLING_HEAD =
      "# Billing\n\nInvoices are reconciled nightly.\n\n## Reconciliation\n\nNightly reconciliation calls `GET /v1/orders/{id}` for every open order.\n";
    const made = makeFakeStore({
      "Orders-API.md": ORDERS_API,
      "Billing.md": "# Billing\n\nInvoices are reconciled nightly.\n",
      "Home.md": "# Home\n",
    });
    const gh = new GitHubStore({ owner: "octo", repo: "wiki", client: made.fake });
    vi.mocked(getStore).mockResolvedValue(new ResilientStore(gh));
    const baseSha = await gh.head();
    const tree = await made.fake.git.createTree({
      owner: "octo",
      repo: "wiki",
      tree: [
        { path: "Orders-API.md", mode: "100644", type: "blob", sha: made.fake.putBlob(ORDERS_API) },
        { path: "Billing.md", mode: "100644", type: "blob", sha: made.fake.putBlob(BILLING_HEAD) },
        { path: "Home.md", mode: "100644", type: "blob", sha: made.fake.putBlob("# Home\n") },
      ],
    });
    const head = await made.fake.git.createCommit({
      owner: "octo",
      repo: "wiki",
      message: "PR head",
      tree: tree.data.sha,
      parents: [baseSha],
      author: { name: "PR Author", email: "pr@example.com" },
    });
    made.fake.openPr(3, ["Billing.md", "docs/notes.txt"]);
    const body = JSON.stringify({
      action: "opened",
      number: 3,
      pull_request: {
        number: 3,
        draft: false,
        base: { sha: baseSha },
        head: { sha: head.data.sha },
      },
    });
    const res = await POST(push(body, { signature: signature(body), event: "pull_request" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; impact: { status: string } };
    expect(json.ok).toBe(true);
    expect(json.impact.status).toBe("commented");
    expect(made.fake.comments).toHaveLength(1);
    expect(made.fake.comments[0]!.body).toContain("wikihub-impact:pr-3");
  });

  it("ignores pull_request events when the store is not GitHub-backed", async () => {
    const { store } = makeFakeStore({ "Home.md": "# Home" });
    vi.mocked(getStore).mockResolvedValue(store);
    const body = JSON.stringify({
      action: "opened",
      number: 1,
      pull_request: { number: 1, draft: false, base: { sha: "b" }, head: { sha: "h" } },
    });
    const res = await POST(push(body, { signature: signature(body), event: "pull_request" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, ignored: true });
  });
});
