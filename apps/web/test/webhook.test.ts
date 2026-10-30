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
});
