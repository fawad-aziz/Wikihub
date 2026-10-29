// @vitest-environment node
// M14: server-side orchestration for attachment uploads (FR-09).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { attachmentLimits, performAttachmentUpload } from "../src/lib/attachments";
import { signSession } from "../src/lib/auth";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const SECRET = "unit-test-attachments-secret";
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

/** A fresh scratch copy of the sample wiki, with optional extra seed files. */
function fresh(seed: Record<string, string> = {}): { dir: string; store: LocalFsStore } {
  const dir = mkdtempSync(path.join(tmpdir(), "wikihub-attachments-"));
  tempDirs.push(dir);
  cpSync(fixtureDir, dir, { recursive: true });
  for (const [file, content] of Object.entries(seed)) {
    writeFileSync(path.join(dir, file), content);
  }
  git(dir, ["init", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "seed"]);
  return { dir, store: new LocalFsStore(dir) };
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const pngBytes = () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 250, 255]);

describe("performAttachmentUpload", () => {
  it("uploads an attachment in one commit and serves it back byte-exact", async () => {
    const { store } = fresh();
    const before = await store.head();
    const res = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "paste-1.png",
      data: pngBytes(),
    });
    expect(res).toMatchObject({
      ok: true,
      name: "paste-1.png",
      href: "/.attachments/paste-1.png",
    });
    if (!res.ok) return;
    expect(res.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(res.sha).toBe(res.commit);
    expect(await store.head()).not.toBe(before);
    expect(await store.listFiles()).toContain(".attachments/paste-1.png");
    const back = await store.readBinary(".attachments/paste-1.png");
    expect(Array.from(back!)).toEqual(Array.from(pngBytes()));
    const log = await store.log({ limit: 1 });
    expect(log[0]!.message).toBe("Add attachment paste-1.png");
  });

  it("picks a collision-safe name when the file already exists", async () => {
    const { store } = fresh();
    const first = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "paste-1.png",
      data: pngBytes(),
    });
    expect(first).toMatchObject({ ok: true, name: "paste-1.png" });
    const second = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "paste-1.png",
      data: pngBytes(),
    });
    expect(second).toMatchObject({
      ok: true,
      name: "paste-1-1.png",
      href: "/.attachments/paste-1-1.png",
    });
    expect(await store.listFiles()).toContain(".attachments/paste-1-1.png");
  });

  it("rejects a disallowed type and writes nothing", async () => {
    const { store } = fresh();
    const before = await store.head();
    const res = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "virus.exe",
      data: new Uint8Array([1, 2, 3]),
    });
    expect(res).toEqual({ ok: false, status: 400, reason: expect.stringContaining(".exe") });
    expect(await store.head()).toBe(before);
    expect(await store.listFiles()).not.toContain(".attachments/virus.exe");
  });

  it("rejects an oversized file and writes nothing", async () => {
    const { store } = fresh();
    const before = await store.head();
    const res = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "big.png",
      data: new Uint8Array(5 * 1024 * 1024 + 1),
    });
    expect(res).toEqual({
      ok: false,
      status: 400,
      reason: expect.stringContaining("5242880"),
    });
    expect(await store.head()).toBe(before);
  });

  it("honors the attachment limits from wikihub.config.json", async () => {
    const { store } = fresh({
      "wikihub.config.json": JSON.stringify({
        roles: { reader: GROUPS.reader, contributor: GROUPS.contributor },
        attachments: { maxBytes: 8, allowedExtensions: ["png"] },
      }),
    });
    const tooBig = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "small.png",
      data: new Uint8Array(9),
    });
    expect(tooBig).toEqual({
      ok: false,
      status: 400,
      reason: expect.stringContaining("the limit is 8"),
    });
    const disallowed = await performAttachmentUpload(store, baseEnv, contrib(), {
      name: "notes.txt",
      data: Uint8Array.from([1]),
    });
    expect(disallowed).toEqual({
      ok: false,
      status: 400,
      reason: expect.stringContaining(".txt"),
    });
  });

  it("refuses a reader and an anonymous caller", async () => {
    const { store } = fresh();
    const asReader = await performAttachmentUpload(store, baseEnv, reader(), {
      name: "a.png",
      data: pngBytes(),
    });
    expect(asReader).toMatchObject({ ok: false, status: 403 });
    const anon = await performAttachmentUpload(store, baseEnv, null, {
      name: "a.png",
      data: pngBytes(),
    });
    expect(anon).toMatchObject({ ok: false, status: 401 });
  });
});

describe("attachmentLimits", () => {
  it("returns the defaults when the config is absent", () => {
    expect(attachmentLimits(null)).toEqual({
      maxBytes: 5 * 1024 * 1024,
      allowedExtensions: ["png", "jpg", "jpeg", "gif", "webp", "txt", "md", "pdf", "zip"],
    });
  });

  it("parses a valid attachments block and lowercases extensions", () => {
    expect(
      attachmentLimits({ attachments: { maxBytes: 1024, allowedExtensions: ["PNG", "txt"] } }),
    ).toEqual({
      maxBytes: 1024,
      allowedExtensions: ["png", "txt"],
    });
  });

  it("falls back to the defaults for a malformed block", () => {
    expect(attachmentLimits({ attachments: "nope" })).toEqual(attachmentLimits(null));
    expect(attachmentLimits({ attachments: { maxBytes: -5, allowedExtensions: [42] } })).toEqual(
      attachmentLimits(null),
    );
  });
});
