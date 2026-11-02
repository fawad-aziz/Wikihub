// @vitest-environment node
// M30: pull request impact comment (IA-07). The pipeline runs on the files a
// PR changed (head vs base SHAs from the webhook payload) and creates or
// updates one marked comment. All GitHub traffic goes to the in-memory fake.
import { describe, expect, it } from "vitest";
import { GitHubStore } from "@wikihub/storage";
import { FakeGitHubClient } from "../../../packages/storage/test/github-fake";
import { commentMarker, isWikiPageFile, renderComment, runPrImpact } from "../src/lib/prImpact";

const AUTHOR = { name: "PR Author", email: "pr@example.com" };
const ENV = { NODE_ENV: "test" } as NodeJS.ProcessEnv;

const ORDERS_API = "# Orders API\n\n## Endpoint\n\n`GET /v1/orders/{id}` returns one order.\n";
const BILLING_BASE = "# Billing\n\nInvoices are reconciled nightly.\n";
const BILLING_HEAD =
  "# Billing\n\nInvoices are reconciled nightly.\n\n## Reconciliation\n\nNightly reconciliation calls `GET /v1/orders/{id}` for every open order.\n";
const HOME = "# Home\n";

function baseFiles(config = JSON.stringify({ roles: {} })): Record<string, string> {
  return {
    "Orders-API.md": ORDERS_API,
    "Billing.md": BILLING_BASE,
    "Home.md": HOME,
    "wikihub.config.json": config,
  };
}

/** Builds a PR head commit (full snapshot semantics) on top of baseSha. */
async function buildHead(
  fake: FakeGitHubClient,
  baseSha: string,
  files: Record<string, string>,
): Promise<string> {
  const tree = Object.entries(files).map(([file, content]) => ({
    path: file,
    mode: "100644" as const,
    type: "blob" as const,
    sha: fake.putBlob(content),
  }));
  const created = await fake.git.createTree({ owner: "octo", repo: "wiki", tree });
  const commit = await fake.git.createCommit({
    owner: "octo",
    repo: "wiki",
    message: "PR head",
    tree: created.data.sha,
    parents: [baseSha],
    author: AUTHOR,
  });
  return commit.data.sha;
}

function storeWith(files: Record<string, string>): { store: GitHubStore; fake: FakeGitHubClient } {
  const fake = new FakeGitHubClient();
  fake.seed(files, "Seed wiki", { name: "Seed", email: "seed@x.io" });
  return { store: new GitHubStore({ owner: "octo", repo: "wiki", client: fake }), fake };
}

describe("runPrImpact", () => {
  it("first run creates one comment naming the affected page", async () => {
    const { store, fake } = storeWith(baseFiles());
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, {
      "Orders-API.md": ORDERS_API,
      "Billing.md": BILLING_HEAD,
      "Home.md": HOME,
      "wikihub.config.json": JSON.stringify({ roles: {} }),
    });
    fake.openPr(7, ["Billing.md", "docs/notes.txt"]);

    const result = await runPrImpact({
      store,
      pr: { number: 7, draft: false, baseSha, headSha },
      env: ENV,
    });
    expect(result).toEqual({ status: "commented", created: true, items: 1 });
    expect(fake.comments).toHaveLength(1);
    const body = fake.comments[0]!.body;
    expect(body.startsWith(commentMarker(7))).toBe(true);
    expect(body).toContain("Orders API");
    expect(body).toContain("GET /v1/orders/{id}");
  });

  it("a second run updates the existing comment instead of adding one", async () => {
    const { store, fake } = storeWith(baseFiles());
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, {
      "Orders-API.md": ORDERS_API,
      "Billing.md": BILLING_HEAD,
      "Home.md": HOME,
      "wikihub.config.json": JSON.stringify({ roles: {} }),
    });
    fake.openPr(7, ["Billing.md"]);
    const pr = { number: 7, draft: false, baseSha, headSha };

    const first = await runPrImpact({ store, pr, env: ENV });
    const second = await runPrImpact({ store, pr, env: ENV });
    expect(first).toMatchObject({ status: "commented", created: true });
    expect(second).toMatchObject({ status: "commented", created: false });
    expect(fake.comments).toHaveLength(1);
  });

  it("no affected pages leaves the configured no-impact line", async () => {
    const { store, fake } = storeWith(baseFiles());
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, {
      "Orders-API.md": ORDERS_API,
      "Billing.md": BILLING_BASE,
      "Home.md": HOME + "\n## About\n\nThis wiki hosts the platform documentation.\n",
      "wikihub.config.json": JSON.stringify({ roles: {} }),
    });
    fake.openPr(8, ["Home.md"]);

    const result = await runPrImpact({
      store,
      pr: { number: 8, draft: false, baseSha, headSha },
      env: ENV,
    });
    expect(result).toEqual({ status: "commented", created: true, items: 0 });
    expect(fake.comments[0]!.body).toContain("No impact found");
  });

  it("no affected pages posts no comment when configured", async () => {
    const config = JSON.stringify({ roles: {}, impactPr: { commentWhenEmpty: "none" } });
    const { store, fake } = storeWith(baseFiles(config));
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, {
      "Orders-API.md": ORDERS_API,
      "Billing.md": BILLING_BASE,
      "Home.md": HOME + "\n## About\n\nThis wiki hosts the platform documentation.\n",
      "wikihub.config.json": config,
    });
    fake.openPr(9, ["Home.md"]);

    const result = await runPrImpact({
      store,
      pr: { number: 9, draft: false, baseSha, headSha },
      env: ENV,
    });
    expect(result).toEqual({ status: "skipped", reason: "no_comment" });
    expect(fake.comments).toHaveLength(0);
  });

  it("draft pull requests are skipped when configured", async () => {
    const config = JSON.stringify({ roles: {}, impactPr: { skipDrafts: true } });
    const { store, fake } = storeWith(baseFiles(config));
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, {
      "Orders-API.md": ORDERS_API,
      "Billing.md": BILLING_HEAD,
      "Home.md": HOME,
      "wikihub.config.json": config,
    });
    fake.openPr(10, ["Billing.md"]);

    const result = await runPrImpact({
      store,
      pr: { number: 10, draft: true, baseSha, headSha },
      env: ENV,
    });
    expect(result).toEqual({ status: "skipped", reason: "draft" });
    expect(fake.comments).toHaveLength(0);
  });

  it("pull requests without wiki pages are skipped", async () => {
    const { store, fake } = storeWith(baseFiles());
    const baseSha = await store.head();
    const headSha = await buildHead(fake, baseSha, baseFiles());
    fake.openPr(11, ["src/app.ts", "README-notes.txt"]);

    const result = await runPrImpact({
      store,
      pr: { number: 11, draft: false, baseSha, headSha },
      env: ENV,
    });
    expect(result).toEqual({ status: "skipped", reason: "no_wiki_pages" });
    expect(fake.comments).toHaveLength(0);
  });
});

describe("comment helpers", () => {
  it("filters wiki page files", () => {
    expect(isWikiPageFile("Billing.md")).toBe(true);
    expect(isWikiPageFile("Setup/Guide.md")).toBe(true);
    expect(isWikiPageFile(".order")).toBe(false);
    expect(isWikiPageFile(".attachments/img.png")).toBe(false);
    expect(isWikiPageFile("src/app.ts")).toBe(false);
  });

  it("renders the marker first and an empty report line", () => {
    const empty = renderComment(4, [], true);
    expect(empty.startsWith(commentMarker(4))).toBe(true);
    expect(empty).toContain("No impact found");
    const full = renderComment(
      4,
      [
        {
          page: "Orders-API.md",
          signals: ["entity"],
          reason: "shared endpoint",
          quote: "GET /v1/orders/{id}",
          confidence: 0.6,
          score: 1,
        },
      ],
      false,
    );
    expect(full.startsWith(commentMarker(4))).toBe(true);
    expect(full).toContain("/wiki/Orders%20API");
    expect(full).toContain("shared endpoint");
  });
});
