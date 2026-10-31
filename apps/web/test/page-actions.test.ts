// @vitest-environment node
// M13: server-side orchestration for move, delete and reorder (FR-06, FR-07, FR-08).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { opLint } from "@wikihub/cli";
import { LocalFsStore } from "@wikihub/storage";
import {
  performDelete,
  performMove,
  performMovePreview,
  performReorder,
} from "../src/lib/pageActions";
import { signSession } from "../src/lib/auth";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const SECRET = "unit-test-page-actions-secret";
const GROUPS = {
  reader: "g-00000000-0000-0000-0000-000000000001",
  contributor: "g-00000000-0000-0000-0000-000000000002",
};

const baseEnv = { NODE_ENV: "test", WIKIHUB_SESSION_SECRET: SECRET } as NodeJS.ProcessEnv;

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

function cookie(groups: string[]): string {
  const token = signSession(
    { userId: "test-user", name: "Test User", email: "test@example.com", groups },
    SECRET,
  );
  return `wikihub_session=${token}`;
}

const contrib = () => cookie([GROUPS.contributor!]);
const reader = () => cookie([GROUPS.reader!]);

const tempDirs: string[] = [];

/** A fresh scratch copy of the sample wiki so each test starts from seed. */
function fresh(): { dir: string; store: LocalFsStore } {
  const dir = mkdtempSync(path.join(tmpdir(), "wikihub-page-actions-"));
  tempDirs.push(dir);
  cpSync(fixtureDir, dir, { recursive: true });
  git(dir, ["init", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "seed"]);
  return { dir, store: new LocalFsStore(dir) };
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("performMovePreview", () => {
  it("reports how many pages will be updated, without writing anything", async () => {
    const { dir, store } = fresh();
    const res = await performMovePreview(store, baseEnv, contrib(), {
      ref: "Setup-Guide",
      to: "",
      title: "Getting Started",
    });
    expect(res).toEqual({ ok: true, rewritten: 3, target: "Getting-Started" });
    expect(git(dir, ["status", "--short"])).toBe("");
  });

  it("refuses a reader", async () => {
    const { store } = fresh();
    const res = await performMovePreview(store, baseEnv, reader(), { ref: "Setup-Guide", to: "" });
    expect(res).toEqual({ ok: false, status: 403, reason: expect.any(String) });
  });

  it("returns 404 for an unknown ref", async () => {
    const { store } = fresh();
    const res = await performMovePreview(store, baseEnv, contrib(), { ref: "Nope", to: "" });
    expect(res).toEqual({ ok: false, status: 404, reason: "Page not found" });
  });
});

describe("performMove", () => {
  it("renames a page, rewrites inbound links and keeps lint clean", async () => {
    const { store } = fresh();
    const res = await performMove(store, baseEnv, contrib(), {
      ref: "Setup-Guide",
      to: "",
      title: "Getting Started",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path).toBe("Getting-Started");
    expect(res.commit).not.toBeNull();

    const home = await store.readFile("Home.md");
    expect(home.content).toContain("Getting-Started");
    const onboarding = await store.readFile("Team-Handbook/Onboarding.md");
    expect(onboarding.content).toContain("Getting-Started");
    const tools = await store.readFile("Getting-Started/Tools.md");
    expect(tools.content).toContain("Getting-Started");
    await expect(store.readFile("Setup-Guide.md")).rejects.toThrow();
    const lint = await opLint(store);
    expect(lint.ok).toBe(true);
  });

  it("moves a child page to the root and updates both .order files", async () => {
    const { store } = fresh();
    const res = await performMove(store, baseEnv, contrib(), {
      ref: "Setup-Guide/Windows",
      to: "",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path).toBe("Windows");
    const rootOrder = (await store.readFile(".order")).content.split("\n");
    expect(rootOrder).toContain("Windows");
    const guideOrder = (await store.readFile("Setup-Guide/.order")).content.split("\n");
    expect(guideOrder).not.toContain("Windows");
    const lint = await opLint(store);
    expect(lint.ok).toBe(true);
  });

  it("refuses to rename onto an existing page", async () => {
    const { store } = fresh();
    const res = await performMove(store, baseEnv, contrib(), {
      ref: "Setup-Guide/Linux",
      to: "Setup-Guide",
      title: "Windows",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown ref", async () => {
    const { store } = fresh();
    const res = await performMove(store, baseEnv, contrib(), { ref: "Nope", to: "" });
    expect(res).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses a reader and an anonymous caller", async () => {
    const { store } = fresh();
    expect(await performMove(store, baseEnv, reader(), { ref: "FAQ", to: "" })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await performMove(store, baseEnv, null, { ref: "FAQ", to: "" })).toMatchObject({
      ok: false,
      status: 401,
    });
  });
});

describe("performDelete", () => {
  it("deletes a page with its sub-pages and updates the parent .order", async () => {
    const { store } = fresh();
    const res = await performDelete(store, baseEnv, contrib(), { ref: "Setup-Guide" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.children).toEqual(["Setup-Guide/Linux", "Setup-Guide/Tools", "Setup-Guide/Windows"]);
    await expect(store.readFile("Setup-Guide.md")).rejects.toThrow();
    await expect(store.readFile("Setup-Guide/Windows.md")).rejects.toThrow();
    const rootOrder = (await store.readFile(".order")).content.split("\n");
    expect(rootOrder).not.toContain("Setup-Guide");
  });

  it("deleting a page without inbound links keeps lint clean", async () => {
    const { store } = fresh();
    const res = await performDelete(store, baseEnv, contrib(), { ref: "FAQ" });
    expect(res.ok).toBe(true);
    const lint = await opLint(store);
    expect(lint.ok).toBe(true);
  });

  it("returns 404 for an unknown ref and refuses a reader", async () => {
    const { store } = fresh();
    expect(await performDelete(store, baseEnv, contrib(), { ref: "Nope" })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await performDelete(store, baseEnv, reader(), { ref: "FAQ" })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await performDelete(store, baseEnv, null, { ref: "FAQ" })).toMatchObject({
      ok: false,
      status: 401,
    });
  });
});

describe("performReorder", () => {
  const ROOT_ORDER = [
    "Home",
    "Setup-Guide",
    "CI-%2D-Pipeline",
    "Team-Handbook",
    "Release-Notes",
    "Architecture-Overview",
    "QA-Checklist",
    "FAQ",
    "Tips-%26-Tricks",
  ];

  it("keeps orphan pages out of the committed .order when the tree lists them", async () => {
    const { dir, store } = fresh();
    // The drag-and-drop client sends the whole tree order, which includes
    // orphan pages (present in the tree, absent from .order). Reordering
    // only rearranges the ordered pages; orphans stay out of the file.
    const withOrphan = [
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "Home",
      "Old-Notes",
      "FAQ",
      "Tips-%26-Tricks",
    ];
    const res = await performReorder(store, baseEnv, contrib(), { dir: "", order: withOrphan });
    expect(res.ok).toBe(true);
    const order = git(dir, ["show", "HEAD:.order"]).trim().split("\n");
    expect(order).toEqual([
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "Home",
      "FAQ",
      "Tips-%26-Tricks",
    ]);
  });

  it("reorders root pages and commits only the .order file", async () => {
    const { dir, store } = fresh();
    const next = [
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "Home",
      "FAQ",
      "Tips-%26-Tricks",
    ];
    const res = await performReorder(store, baseEnv, contrib(), { dir: "", order: next });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.commit).not.toBeNull();
    const changed = git(dir, ["show", "--name-only", "--format=", "HEAD"])
      .trim()
      .split("\n")
      .filter((line) => line !== "");
    expect(changed).toEqual([".order"]);
    const content = (await store.readFile(".order")).content.split("\n");
    expect(content.slice(0, next.length)).toEqual(next);
    const lint = await opLint(store);
    expect(lint.ok).toBe(true);
  });

  it("reorders a nested folder and commits only that .order file", async () => {
    const { dir, store } = fresh();
    const res = await performReorder(store, baseEnv, contrib(), {
      dir: "Setup-Guide",
      order: ["Tools", "Windows", "Linux"],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const changed = git(dir, ["show", "--name-only", "--format=", "HEAD"])
      .trim()
      .split("\n")
      .filter((line) => line !== "");
    expect(changed).toEqual(["Setup-Guide/.order"]);
  });

  it("does not commit when the order is unchanged", async () => {
    const { store } = fresh();
    const res = await performReorder(store, baseEnv, contrib(), { dir: "", order: ROOT_ORDER });
    expect(res).toEqual({ ok: true, sha: expect.any(String), commit: null });
  });

  it("refuses an order that is not a permutation of the current siblings", async () => {
    const { store } = fresh();
    const missing = ROOT_ORDER.filter((name) => name !== "FAQ");
    expect(
      await performReorder(store, baseEnv, contrib(), { dir: "", order: missing }),
    ).toMatchObject({ ok: false, status: 400 });
    const extra = [...ROOT_ORDER, "Invented-Page"];
    expect(
      await performReorder(store, baseEnv, contrib(), { dir: "", order: extra }),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("returns 404 for an unknown directory", async () => {
    const { store } = fresh();
    const res = await performReorder(store, baseEnv, contrib(), { dir: "Nope", order: [] });
    expect(res).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses a reader and an anonymous caller", async () => {
    const { store } = fresh();
    expect(
      await performReorder(store, baseEnv, reader(), { dir: "", order: ROOT_ORDER }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await performReorder(store, baseEnv, null, { dir: "", order: ROOT_ORDER }),
    ).toMatchObject({ ok: false, status: 401 });
  });
});
