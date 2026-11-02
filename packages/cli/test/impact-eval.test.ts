// @vitest-environment node
// M31: evaluation harness and feedback report (IA-09, IA-10). The eval
// replays a golden set through the real candidate + judge pipeline and
// scores it; the feedback report joins feedback.jsonl clicks with the
// signals recorded in reports.jsonl.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { UsageError } from "../src/args.js";
import { evalGoldenSet, feedbackReport, loadGoldenFile } from "../src/ops/impactEval.js";
import { recordFeedback, recordReport, type ImpactReport } from "../src/ops/impact.js";
import { makeStore } from "../src/store.js";
import { EXIT } from "../src/output.js";
import { rmTree, seedWiki } from "./helpers.js";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, "..", "..", "..", "fixtures", "golden", "impact.json");
const ENV = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
const repos: string[] = [];

afterEach(() => {
  while (repos.length > 0) rmTree(repos.pop()!);
});

describe("evalGoldenSet (M31)", () => {
  it("replays the fixture golden set with a stable score", async () => {
    const repo = seedWiki();
    repos.push(repo);
    const changes = loadGoldenFile(GOLDEN);
    const first = await evalGoldenSet(
      makeStore("sample", { ...ENV, WIKIHUB_REPO: repo }),
      changes,
      {
        env: ENV,
      },
    );
    const second = await evalGoldenSet(
      makeStore("sample", { ...ENV, WIKIHUB_REPO: repo }),
      changes,
      {
        env: ENV,
      },
    );
    expect(first).toEqual(second);
    expect(first.precision).toBe(1);
    expect(first.recall).toBe(0.8);
    expect(first.totals).toEqual({ predicted: 4, expected: 5, hits: 4 });
    expect(first.changes[0]).toMatchObject({
      path: "Old-Notes",
      predicted: ["Home", "Setup-Guide", "Setup-Guide/Tools", "Team-Handbook/Onboarding"],
      hits: ["Home", "Setup-Guide", "Setup-Guide/Tools", "Team-Handbook/Onboarding"],
    });
    expect(first.changes[1]).toMatchObject({ path: "Tips-%26-Tricks", predicted: [] });
    expect(first.changes[2]).toMatchObject({ path: "FAQ", predicted: [], misses: ["Setup-Guide"] });
  });

  it("is a pure replay: the same store state scores identically on rerun", async () => {
    const repo = seedWiki();
    repos.push(repo);
    const changes = loadGoldenFile(GOLDEN);
    const env = { ...ENV, WIKIHUB_REPO: repo };
    const a = await evalGoldenSet(makeStore("sample", env), changes, { env });
    const b = await evalGoldenSet(makeStore("sample", env), changes, { env });
    expect(a.changes).toEqual(b.changes);
    expect(a.precision).toBe(b.precision);
    expect(a.recall).toBe(b.recall);
  });
});

describe("loadGoldenFile (M31)", () => {
  it("rejects malformed JSON and bad shapes with a usage error", () => {
    const dir = mkdtempSync(join(tmpdir(), "wikihub-golden-"));
    try {
      const badJson = join(dir, "bad.json");
      writeFileSync(badJson, "{ not json", "utf8");
      expect(() => loadGoldenFile(badJson)).toThrow(UsageError);
      const badShape = join(dir, "shape.json");
      writeFileSync(badShape, JSON.stringify({ changes: [{ path: "A" }] }), "utf8");
      expect(() => loadGoldenFile(badShape)).toThrow(UsageError);
      const missing = join(dir, "missing.json");
      expect(() => loadGoldenFile(missing)).toThrow(UsageError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("feedbackReport (M31)", () => {
  it("aggregates clicks by signal and counts unmatched lines", () => {
    const dir = mkdtempSync(join(tmpdir(), "wikihub-fb-"));
    try {
      const report: ImpactReport = {
        mode: "on",
        path: "Home",
        trivial: false,
        items: [
          {
            page: "Billing.md",
            signals: ["entity", "search"],
            reason: "shares the orders endpoint",
            quote: "GET /v1/orders/{id}",
            confidence: 0.8,
            score: 1,
          },
          {
            page: "QA-Checklist.md",
            signals: ["search"],
            reason: "mentions the checklist",
            quote: "checklist",
            confidence: 0.3,
            score: 0.5,
          },
        ],
        errors: [],
        modelCalls: 2,
        changedSections: ["Home"],
        addedSections: [],
        removedSections: [],
      };
      recordReport(dir, report);
      recordFeedback(dir, {
        ref: "Home",
        candidate: "Billing.md",
        quote: "GET /v1/orders/{id}",
        useful: true,
      });
      recordFeedback(dir, {
        ref: "Home.md",
        candidate: "QA-Checklist.md",
        quote: "checklist",
        useful: false,
      });
      recordFeedback(dir, { ref: "Ghost", candidate: "Nowhere.md", quote: "q", useful: true });
      const fb = feedbackReport(dir);
      expect(fb.entries).toBe(3);
      expect(fb.useful).toBe(2);
      expect(fb.notUseful).toBe(1);
      expect(fb.unmatched).toBe(1);
      expect(fb.bySignal).toEqual([
        { signal: "entity", total: 1, useful: 1, rate: 1 },
        { signal: "search", total: 2, useful: 1, rate: 0.5 },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles an empty data dir", () => {
    const dir = mkdtempSync(join(tmpdir(), "wikihub-fb-"));
    try {
      expect(feedbackReport(dir)).toEqual({
        entries: 0,
        useful: 0,
        notUseful: 0,
        unmatched: 0,
        bySignal: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("wikihub impact eval / feedback (M31 wiring)", () => {
  it("runs eval through the CLI with a stable JSON contract", async () => {
    const repo = seedWiki();
    repos.push(repo);
    const { run } = await import("../src/main.js");
    const { captureIo } = await import("../src/output.js");
    const { io, out } = captureIo();
    const code = await run(["impact", "eval", "--golden", GOLDEN, "--json"], io, {
      ...ENV,
      WIKIHUB_REPO: repo,
    });
    expect(code).toBe(EXIT.ok);
    const json = JSON.parse(out.join("\n")) as {
      precision: number;
      recall: number;
      changes: unknown[];
    };
    expect(json.precision).toBe(1);
    expect(json.recall).toBe(0.8);
    expect(json.changes).toHaveLength(3);
  });

  it("runs the feedback report through the CLI", async () => {
    const repo = seedWiki();
    repos.push(repo);
    const dir = mkdtempSync(join(tmpdir(), "wikihub-fb-"));
    try {
      const { run } = await import("../src/main.js");
      const { captureIo } = await import("../src/output.js");
      recordFeedback(dir, { ref: "Home", candidate: "Billing.md", quote: "q", useful: true });
      const { io, out } = captureIo();
      const code = await run(["impact", "feedback", "--data-dir", dir, "--json"], io, {
        ...ENV,
        WIKIHUB_REPO: repo,
      });
      expect(code).toBe(EXIT.ok);
      const json = JSON.parse(out.join("\n")) as { entries: number; bySignal: unknown[] };
      expect(json.entries).toBe(1);
      expect(json.bySignal).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
