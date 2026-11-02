// @vitest-environment node
// M29: impact check in the editor (server-side orchestration). A temp repo
// seeded from the fixture carries the same planted pages as the CLI tests.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { performImpactCheck, performImpactFeedback, performImpactMode } from "../src/lib/impact";
import { signSession } from "../src/lib/auth";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const SECRET = "unit-test-session-secret";
const CONTRIBUTOR = "g-00000000-0000-0000-0000-000000000002";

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

let repoDir: string;
let shadowRepo: string;
let dataDir: string;
let store: LocalFsStore;

let baseEnv: NodeJS.ProcessEnv;

function git(dir: string, args: string[]): void {
  execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
}

function cookie(): string {
  const token = signSession(
    { userId: "test-user", name: "Test User", email: "test@example.com", groups: [CONTRIBUTOR] },
    SECRET,
  );
  return `wikihub_session=${token}`;
}

function seed(dir: string, withShadowConfig: boolean): void {
  cpSync(fixtureDir, dir, { recursive: true });
  writeFileSync(path.join(dir, "Orders-API.md"), ORDER_V1, "utf8");
  writeFileSync(path.join(dir, "Billing.md"), BILLING, "utf8");
  if (withShadowConfig) {
    const configPath = path.join(dir, "wikihub.config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    config.impact = "shadow";
    writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  }
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.name", "Test"]);
  git(dir, ["config", "user.email", "t@x.io"]);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-m", "seed"]);
  writeFileSync(path.join(dir, "Orders-API.md"), ORDER_V2, "utf8");
  git(dir, ["commit", "-am", "retries"]);
}

beforeAll(() => {
  repoDir = mkdtempSync(path.join(tmpdir(), "wikihub-impact-"));
  shadowRepo = mkdtempSync(path.join(tmpdir(), "wikihub-impact-shadow-"));
  dataDir = mkdtempSync(path.join(tmpdir(), "wikihub-impact-data-"));
  seed(repoDir, false);
  seed(shadowRepo, true);
  store = new LocalFsStore(repoDir);
  baseEnv = {
    NODE_ENV: "test",
    WIKIHUB_SESSION_SECRET: SECRET,
    WIKIHUB_IMPACT_DATA: dataDir,
  };
});

afterAll(() => {
  for (const dir of [repoDir, shadowRepo, dataDir]) rmSync(dir, { recursive: true, force: true });
});

describe("performImpactMode", () => {
  it("reads the mode from wikihub.config.json", async () => {
    expect(await performImpactMode(store, baseEnv)).toBe("on");
    expect(await performImpactMode(new LocalFsStore(shadowRepo), baseEnv)).toBe("shadow");
  });
});

describe("performImpactCheck", () => {
  it("refuses anonymous callers with 401", async () => {
    const result = await performImpactCheck(baseEnv, null, store, {
      ref: "Orders API",
      content: ORDER_V1,
    });
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("names the planted page with its href, quote and signals", async () => {
    const result = await performImpactCheck(baseEnv, cookie(), store, {
      ref: "Orders API",
      content: ORDER_V1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe("on");
    expect(result.trivial).toBe(false);
    const item = result.items.find((i) => i.page === "Billing.md");
    expect(item).toBeDefined();
    expect(item!.href).toBe("/wiki/Billing");
    expect(item!.quote).toBe("GET /v1/orders/{id}");
    expect(item!.signals).toContain("entity");
  });

  it("reports trivial drafts without judging", async () => {
    const head = (await store.readFile("Orders-API.md")).content;
    const result = await performImpactCheck(baseEnv, cookie(), store, {
      ref: "Orders API",
      content: head.replace("backoff.", "back-off."),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.trivial).toBe(true);
    expect(result.items).toEqual([]);
    expect(result.modelCalls).toBe(0);
  });

  it("records one line per feedback click", async () => {
    const result = await performImpactFeedback(baseEnv, cookie(), store, {
      ref: "Orders API",
      candidate: "Billing.md",
      quote: "GET /v1/orders/{id}",
      useful: true,
    });
    expect(result).toEqual({ ok: true });
    const lines = readFileSync(path.join(dataDir, "feedback.jsonl"), "utf8").trim().split("\n");
    const last = JSON.parse(lines[lines.length - 1]!);
    expect(last).toMatchObject({ candidate: "Billing.md", useful: true });
  });

  it("refuses anonymous feedback with 401", async () => {
    const result = await performImpactFeedback(baseEnv, null, store, {
      ref: "Orders API",
      candidate: "Billing.md",
      quote: "",
      useful: false,
    });
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("shadow mode returns no items but stores the report", async () => {
    const shadowDataDir = path.join(shadowRepo, "impact-data");
    const env = { ...baseEnv, WIKIHUB_IMPACT_DATA: shadowDataDir };
    const result = await performImpactCheck(env, cookie(), new LocalFsStore(shadowRepo), {
      ref: "Orders API",
      content: ORDER_V1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe("shadow");
    expect(result.items).toEqual([]);
    const lines = readFileSync(path.join(shadowDataDir, "reports.jsonl"), "utf8")
      .trim()
      .split("\n");
    const stored = JSON.parse(lines[lines.length - 1]!) as { items: { page: string }[] };
    expect(stored.items.map((i) => i.page)).toContain("Billing.md");
  });
});
