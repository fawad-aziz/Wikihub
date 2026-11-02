// @vitest-environment node
// M29: the shared impact pipeline, CLI side. A temp git repo is seeded from
// fixtures/sample-wiki with a planted page (Billing.md) that shares an
// endpoint entity with Orders-API.md.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { cosineSimilarity } from "@wikihub/impact";
import {
  HeuristicLlmClient,
  WordHashEmbedder,
  impactMode,
  opImpact,
  recordFeedback,
} from "../src/index.js";
import { cli, jsonOf, seedWiki } from "./helpers.js";

const ORDER_V1 = [
  "# Orders API",
  "",
  "## Endpoints",
  "",
  "Read one order with `GET /v1/orders/{id}`.",
  "",
].join("\n");

const ORDER_V2 = [
  "# Orders API",
  "",
  "## Endpoints",
  "",
  "Read one order with `GET /v1/orders/{id}`.",
  "",
  "## Retries",
  "",
  "Clients retry `GET /v1/orders/{id}` with exponential backoff.",
  "",
].join("\n");

const BILLING = [
  "# Billing",
  "",
  "## Invoices",
  "",
  "Invoices are generated from `GET /v1/orders/{id}` responses.",
  "",
].join("\n");

const repos: string[] = [];

function git(root: string, ...args: string[]): void {
  execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
}

/** Seeds a fresh repo, plants the pages, then makes a non-trivial v2 commit. */
function plantRepo(impactSetting: "off" | "shadow" | undefined = undefined): string {
  const dir = seedWiki();
  repos.push(dir);
  writeFileSync(path.join(dir, "Orders-API.md"), ORDER_V1, "utf8");
  writeFileSync(path.join(dir, "Billing.md"), BILLING, "utf8");
  if (impactSetting !== undefined) {
    const configPath = path.join(dir, "wikihub.config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    config.impact = impactSetting;
    writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "plant impact pages");
  writeFileSync(path.join(dir, "Orders-API.md"), ORDER_V2, "utf8");
  git(dir, "commit", "-am", "add retries section");
  return dir;
}

afterAll(() => {
  for (const dir of repos) rmSync(dir, { recursive: true, force: true });
});

describe("impactMode", () => {
  it("lets the wiki setting win over the default", () => {
    expect(impactMode({ impact: "on" }, true)).toBe("on");
    expect(impactMode({ impact: "shadow" }, false)).toBe("shadow");
    expect(impactMode({ impact: "off" }, false)).toBe("off");
  });

  it("defaults to on in development and shadow in production", () => {
    expect(impactMode(null, false)).toBe("on");
    expect(impactMode({ name: "Sample Wiki" }, true)).toBe("shadow");
  });
});

describe("opImpact", () => {
  it("names the planted page with an entity signal and a verbatim quote", async () => {
    const store = new LocalFsStore(plantRepo());
    const { report, recorded } = await opImpact(store, { path: "Orders API" });
    expect(recorded).toBe(false);
    expect(report.mode).toBe("on");
    expect(report.trivial).toBe(false);
    const item = report.items.find((i) => i.page === "Billing.md");
    expect(item).toBeDefined();
    expect(item!.signals).toContain("entity");
    expect(item!.quote).toBe("GET /v1/orders/{id}");
    expect((await store.readFile("Billing.md")).content).toContain(item!.quote);
    expect(report.addedSections).toContain("Retries");
  });

  it("is deterministic across runs", async () => {
    const store = new LocalFsStore(plantRepo());
    const first = await opImpact(store, { path: "Orders API" });
    const second = await opImpact(store, { path: "Orders API" });
    expect(second.report).toEqual(first.report);
  });

  it("skips the judge for typo-sized changes", async () => {
    const dir = plantRepo();
    const file = path.join(dir, "Orders-API.md");
    writeFileSync(file, ORDER_V2.replace("backoff.", "back-off."), "utf8");
    git(dir, "commit", "-am", "typo");
    const { report } = await opImpact(new LocalFsStore(dir), { path: "Orders API" });
    expect(report.trivial).toBe(true);
    expect(report.items).toEqual([]);
    expect(report.modelCalls).toBe(0);
  });

  it("shadow mode records the report and hides the items", async () => {
    const dir = plantRepo("shadow");
    const dataDir = path.join(dir, "impact-data");
    const { report, recorded } = await opImpact(new LocalFsStore(dir), {
      path: "Orders API",
      dataDir,
    });
    expect(report.mode).toBe("shadow");
    expect(recorded).toBe(true);
    expect(report.items).toEqual([]);
    const lines = readFileSync(path.join(dataDir, "reports.jsonl"), "utf8").trim().split("\n");
    const stored = JSON.parse(lines[lines.length - 1]!) as { items: { page: string }[] };
    expect(stored.items.map((i) => i.page)).toContain("Billing.md");
  });

  it("off mode runs no pipeline", async () => {
    const dir = plantRepo("off");
    const { report, recorded } = await opImpact(new LocalFsStore(dir), { path: "Orders API" });
    expect(report.mode).toBe("off");
    expect(recorded).toBe(false);
    expect(report.items).toEqual([]);
    expect(report.modelCalls).toBe(0);
  });

  it("compares against --from-ref when given", async () => {
    const dir = plantRepo();
    const store = new LocalFsStore(dir);
    const v2Sha = await store.head();
    const file = path.join(dir, "Orders-API.md");
    writeFileSync(file, ORDER_V1, "utf8");
    git(dir, "commit", "-am", "drop retries");
    const { report } = await opImpact(store, { path: "Orders API", fromRef: v2Sha });
    expect(report.removedSections).toContain("Retries");
    expect(report.trivial).toBe(false);
  });

  it("throws not_found for unknown pages", async () => {
    const dir = plantRepo();
    await expect(opImpact(new LocalFsStore(dir), { path: "Nope" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("records one line per feedback entry", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "wikihub-fb-"));
    repos.push(dataDir);
    recordFeedback(dataDir, {
      ref: "Orders API",
      candidate: "Billing.md",
      quote: "GET /v1/orders/{id}",
      useful: true,
    });
    const line = readFileSync(path.join(dataDir, "feedback.jsonl"), "utf8").trim();
    expect(JSON.parse(line)).toMatchObject({ candidate: "Billing.md", useful: true });
  });
});

describe("wikihub impact command", () => {
  it("prints the affected page and a JSON report", async () => {
    const dir = plantRepo();
    const human = await cli(["impact", "Orders API"], dir);
    expect(human.code).toBe(0);
    expect(human.out.join("\n")).toContain("Billing.md");
    const jsonResult = await cli(["impact", "Orders API", "--json"], dir);
    expect(jsonResult.code).toBe(0);
    const data = jsonOf(jsonResult);
    expect(data.mode).toBe("on");
    expect((data.items as Array<{ page: string }>).map((i) => i.page)).toContain("Billing.md");
  });

  it("rejects a missing path with a usage error", async () => {
    const dir = plantRepo();
    const result = await cli(["impact"], dir);
    expect(result.code).toBe(6);
  });
});

describe("local providers", () => {
  const userMessage = (after: string, sectionText: string): string =>
    JSON.stringify({
      changedPage: { path: "X.md", before: "", after },
      diff: { changedSections: [], addedSections: [], removedSections: [] },
      candidate: { path: "Y.md", title: "Y", sections: [{ heading: "", text: sectionText }] },
    });

  it("marks a candidate affected when a changed entity appears in it", async () => {
    const client = new HeuristicLlmClient();
    const raw = await client.complete([
      {
        role: "user",
        content: userMessage(
          "Set `ci.load.rps` in the job.",
          "The baseline reads `ci.load.rps` daily.",
        ),
      },
    ]);
    const verdict = JSON.parse(raw) as { affected: boolean; quote: string };
    expect(verdict.affected).toBe(true);
    expect(verdict.quote).toBe("ci.load.rps");
  });

  it("marks a candidate unaffected when no entity matches", async () => {
    const client = new HeuristicLlmClient();
    const raw = await client.complete([
      {
        role: "user",
        content: userMessage("Set `ci.load.rps` in the job.", "Nothing to do here."),
      },
    ]);
    const verdict = JSON.parse(raw) as { affected: boolean; quote: string };
    expect(verdict.affected).toBe(false);
    expect(verdict.quote).toBe("");
  });

  it("embeds similar texts close together and unrelated texts at zero", async () => {
    const embedder = new WordHashEmbedder();
    const vectors = await embedder.embed([
      "ci.load.rps baseline",
      "ci.load.rps target",
      "zebra quantum",
    ]);
    expect(cosineSimilarity(vectors[0]!, vectors[1]!)).toBeGreaterThan(0.5);
    expect(cosineSimilarity(vectors[0]!, vectors[2]!)).toBe(0);
  });
});
