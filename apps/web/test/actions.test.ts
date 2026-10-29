// @vitest-environment node
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { performCreate, performSave, resolveActor } from "../src/lib/actions";
import { signSession } from "../src/lib/auth";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const SECRET = "unit-test-session-secret";
const GROUPS = {
  reader: "g-00000000-0000-0000-0000-000000000001",
  contributor: "g-00000000-0000-0000-0000-000000000002",
};

let repoDir: string;
let store: LocalFsStore;

function git(dir: string, args: string[]): void {
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

function cookie(groups: string[]): string {
  const token = signSession(
    { userId: "test-user", name: "Test User", email: "test@example.com", groups },
    SECRET,
  );
  return `wikihub_session=${token}`;
}

const baseEnv = { NODE_ENV: "test", WIKIHUB_SESSION_SECRET: SECRET } as NodeJS.ProcessEnv;

beforeAll(() => {
  repoDir = mkdtempSync(path.join(tmpdir(), "wikihub-actions-"));
  cpSync(fixtureDir, repoDir, { recursive: true });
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
  store = new LocalFsStore(repoDir);
});

afterAll(() => {
  rmSync(repoDir, { recursive: true, force: true });
});

describe("resolveActor", () => {
  it("returns null without a cookie and without a dev role", async () => {
    expect(await resolveActor(baseEnv, null, store)).toBeNull();
  });

  it("maps a session cookie to the highest configured role", async () => {
    const actor = await resolveActor(baseEnv, cookie([GROUPS.reader!, GROUPS.contributor!]), store);
    expect(actor).not.toBeNull();
    expect(actor?.role).toBe("contributor");
    expect(actor?.user.name).toBe("Test User");
  });

  it("returns null for a session with no configured group", async () => {
    expect(await resolveActor(baseEnv, cookie(["g-not-in-config"]), store)).toBeNull();
  });

  it("uses the dev bypass role outside production", async () => {
    const env = { ...baseEnv, WIKIHUB_DEV_ROLE: "admin" };
    const actor = await resolveActor(env, null, store);
    expect(actor?.role).toBe("admin");
    expect(actor?.user.userId).toBe("dev-admin");
  });

  it("refuses the dev bypass in production", async () => {
    const env = {
      NODE_ENV: "production",
      WIKIHUB_SESSION_SECRET: SECRET,
      WIKIHUB_DEV_ROLE: "admin",
    } as NodeJS.ProcessEnv;
    expect(await resolveActor(env, null, store)).toBeNull();
  });
});

describe("performCreate", () => {
  it("returns 401 when there is no actor", async () => {
    const res = await performCreate(store, baseEnv, null, {
      parent: "",
      title: "X",
      content: "x",
    });
    expect(res).toMatchObject({ ok: false, status: 401 });
  });

  it("returns 403 for a reader", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.reader!]), {
      parent: "",
      title: "X",
      content: "x",
    });
    expect(res).toMatchObject({ ok: false, status: 403 });
  });

  it("creates a page under a parent and updates the parent .order", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.contributor!]), {
      parent: "Setup Guide",
      title: "M12 Test",
      content: "# M12 Test\n",
    });
    expect(res).toMatchObject({ ok: true, path: "Setup-Guide/M12-Test" });
    const file = await store.readFile("Setup-Guide/M12-Test.md");
    expect(file.content).toBe("# M12 Test\n");
    const order = await store.readFile("Setup-Guide/.order");
    expect(order.content.split("\n")).toContain("M12-Test");
    const log = await store.log({ limit: 1 });
    expect(log[0]?.author.name).toBe("Test User");
  });

  it("creates a top-level page for an empty parent", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.contributor!]), {
      parent: "",
      title: "M12 Root Page",
      content: "# M12 Root Page\n",
    });
    expect(res).toMatchObject({ ok: true, path: "M12-Root-Page" });
  });

  it("rejects an invalid title with 400 and the validation reason", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.contributor!]), {
      parent: "Home",
      title: "Bad/Title",
      content: "x",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      if (res.status === 400 || res.status === 404 || res.status === 500) {
        expect(res.reason).toContain("Invalid title");
      }
    }
  });

  it("rejects a duplicate title under the same parent with 400", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.contributor!]), {
      parent: "",
      title: "Home",
      content: "x",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      if (res.status === 400 || res.status === 404 || res.status === 500) {
        expect(res.reason).toMatch(/already exists/i);
      }
    }
  });

  it("returns 404 when the parent does not exist", async () => {
    const res = await performCreate(store, baseEnv, cookie([GROUPS.contributor!]), {
      parent: "No Such Parent",
      title: "X",
      content: "x",
    });
    expect(res).toMatchObject({ ok: false, status: 404 });
  });
});

describe("performSave", () => {
  it("returns 401 when there is no actor", async () => {
    const before = await store.readFile("Old-Notes.md");
    const res = await performSave(store, baseEnv, null, {
      ref: "Old Notes",
      content: "x",
      ifSha: before.sha,
    });
    expect(res).toMatchObject({ ok: false, status: 401 });
  });

  it("returns 403 for a reader", async () => {
    const before = await store.readFile("Old-Notes.md");
    const res = await performSave(store, baseEnv, cookie([GROUPS.reader!]), {
      ref: "Old Notes",
      content: "x",
      ifSha: before.sha,
    });
    expect(res).toMatchObject({ ok: false, status: 403 });
  });

  it("saves for a contributor with a fresh sha and authors the commit as the user", async () => {
    const before = await store.readFile("Tips-%26-Tricks.md");
    const res = await performSave(store, baseEnv, cookie([GROUPS.contributor!]), {
      ref: "Tips & Tricks",
      content: "# Tips & Tricks\n\nUpdated by M12.\n",
      ifSha: before.sha,
    });
    expect(res).toMatchObject({ ok: true, path: "Tips-%26-Tricks" });
    const log = await store.log({ limit: 1 });
    expect(log[0]?.author.name).toBe("Test User");
    const after = await store.readFile("Tips-%26-Tricks.md");
    expect(after.content).toBe("# Tips & Tricks\n\nUpdated by M12.\n");
  });

  it("returns the newer content on a stale sha and does not overwrite it", async () => {
    const before = await store.readFile("Old-Notes.md");
    const first = await performSave(store, baseEnv, cookie([GROUPS.contributor!]), {
      ref: "Old Notes",
      content: "# Old Notes\n\nFirst save.\n",
      ifSha: before.sha,
    });
    expect(first.ok).toBe(true);
    const second = await performSave(store, baseEnv, cookie([GROUPS.contributor!]), {
      ref: "Old Notes",
      content: "# Old Notes\n\nStale draft.\n",
      ifSha: before.sha,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.status).toBe(409);
      if (second.status === 409) {
        expect(second.currentSha).toBe((first as { sha: string }).sha);
        expect(second.currentContent).toBe("# Old Notes\n\nFirst save.\n");
      }
    }
    const after = await store.readFile("Old-Notes.md");
    expect(after.content).toBe("# Old Notes\n\nFirst save.\n");
  });

  it("returns 404 for an unknown page", async () => {
    const res = await performSave(store, baseEnv, cookie([GROUPS.contributor!]), {
      ref: "No Such Page",
      content: "x",
      ifSha: "0".repeat(40),
    });
    expect(res).toMatchObject({ ok: false, status: 404 });
  });
});
