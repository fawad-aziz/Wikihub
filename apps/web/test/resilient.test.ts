// @vitest-environment node
// M22: ResilientStore - cached reads and disabled saves during a GitHub outage (NF-08).
import { describe, expect, it } from "vitest";
import { WikiError, notFound } from "@wikihub/core";
import {
  NetworkStoreError,
  type Author,
  type LogEntry,
  type ReadResult,
  type WikiStore,
  type WriteChange,
  type WriteResult,
} from "@wikihub/storage";
import { ResilientStore } from "../src/lib/resilient";

const AUTHOR: Author = { name: "Tester", email: "t@example.com" };

/** A WikiStore over fixed content that can be switched "down" (transient failure). */
class FlakyStore implements WikiStore {
  readonly capabilities = { pr: false };
  down = false;
  missing = new Set<string>();
  headSha = "sha-one";
  clearCachesCalls = 0;
  writeCount = 0;
  deleteCount = 0;

  private fail(): void {
    if (this.down) throw new NetworkStoreError("GitHub API unreachable: connection reset");
  }

  async head(): Promise<string> {
    this.fail();
    return this.headSha;
  }

  async listFiles(): Promise<string[]> {
    this.fail();
    return ["Home.md", "News.md", "logo.png"];
  }

  async readFile(path: string): Promise<ReadResult> {
    this.fail();
    if (this.missing.has(path)) throw notFound(path);
    return {
      content: `content of ${path} at ${this.headSha}`,
      sha: `blob-${path}@${this.headSha}`,
    };
  }

  async readBinary(path: string): Promise<Uint8Array | null> {
    this.fail();
    return path === "logo.png" ? new Uint8Array([1, 2, 3]) : null;
  }

  async readFileAt(path: string, sha: string): Promise<string | null> {
    this.fail();
    return `old ${path} at ${sha}`;
  }

  async writeFiles(_change: WriteChange): Promise<WriteResult> {
    this.fail();
    this.writeCount += 1;
    this.headSha = `sha-written-${this.writeCount}`;
    return { sha: this.headSha, commit: this.headSha, pr: null };
  }

  async deleteFiles(
    paths: string[],
    _opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    this.fail();
    this.deleteCount += 1;
    this.headSha = `sha-deleted-${this.deleteCount}:${paths.join(",")}`;
    return { sha: this.headSha, commit: this.headSha, pr: null };
  }

  async log(): Promise<LogEntry[]> {
    this.fail();
    return [
      { sha: this.headSha, author: AUTHOR, date: "2026-01-01T00:00:00.000Z", message: "seed" },
    ];
  }

  clearCaches(): void {
    this.clearCachesCalls += 1;
  }
}

/** Reads every method once so the wrapper's snapshot is fully warm. */
async function warm(resilient: ResilientStore): Promise<void> {
  await resilient.head();
  await resilient.listFiles();
  await resilient.readFile("Home.md");
  await resilient.readFile("News.md");
  await resilient.readBinary("logo.png");
  await resilient.readBinary("absent.bin");
  await resilient.readFileAt("News.md", "sha-zero");
  await resilient.log();
}

const WRITE = {
  baseSha: "sha-one",
  writes: { "Home.md": "new" },
  deletes: [],
  message: "m",
  author: AUTHOR,
};

describe("ResilientStore", () => {
  it("serves cached content and reports degraded while GitHub is down", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    await warm(resilient);
    expect(resilient.storeStatus?.()).toBe("live");

    flaky.down = true;
    expect(resilient.storeStatus?.()).toBe("live"); // status flips on the next failing call
    expect(await resilient.head()).toBe("sha-one");
    expect(resilient.storeStatus?.()).toBe("degraded");
    expect(resilient.isReadOnly).toBe(true);

    const home = await resilient.readFile("Home.md");
    expect(home.content).toBe("content of Home.md at sha-one");
    expect(home.sha).toBe("blob-Home.md@sha-one");
    expect(await resilient.listFiles()).toEqual(["Home.md", "News.md", "logo.png"]);
    expect(await resilient.readBinary("logo.png")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await resilient.readBinary("absent.bin")).toBeNull();
    expect(await resilient.readFileAt("News.md", "sha-zero")).toBe("old News.md at sha-zero");
    expect(await resilient.log()).toHaveLength(1);
  });

  it("disables saves while degraded (forbidden read_only)", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    await warm(resilient);
    flaky.down = true;
    await resilient.head(); // trips the degrade

    await expect(resilient.writeFiles(WRITE)).rejects.toMatchObject({
      code: "forbidden",
      details: { reason: "read_only" },
    });
    await expect(
      resilient.deleteFiles(["News.md"], { baseSha: "sha-one", message: "m", author: AUTHOR }),
    ).rejects.toMatchObject({
      code: "forbidden",
      details: { reason: "read_only" },
    });
    expect(flaky.writeCount).toBe(0);
    expect(flaky.deleteCount).toBe(0);
  });

  it("rethrows transient errors for paths that were never cached", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    flaky.down = true;
    await expect(resilient.head()).rejects.toBeInstanceOf(NetworkStoreError);
    expect(resilient.storeStatus?.()).toBe("unavailable");
    await expect(resilient.readFile("News.md")).rejects.toBeInstanceOf(NetworkStoreError);
    expect(resilient.storeStatus?.()).toBe("unavailable");
  });

  it("reports unavailable for a fresh wrapper that has never read successfully", async () => {
    const flaky = new FlakyStore();
    flaky.down = true;
    const resilient = new ResilientStore(flaky);
    expect(resilient.storeStatus?.()).toBe("live");
    await expect(resilient.head()).rejects.toBeInstanceOf(NetworkStoreError);
    expect(resilient.storeStatus?.()).toBe("unavailable");
    expect(resilient.isReadOnly).toBe(false);
  });

  it("recovers to live and writes succeed again", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    await warm(resilient);
    flaky.down = true;
    await resilient.head();
    expect(resilient.storeStatus?.()).toBe("degraded");

    flaky.down = false;
    const result = await resilient.writeFiles(WRITE);
    expect(resilient.storeStatus?.()).toBe("live");
    expect(result.commit).not.toBeNull();
    expect(await resilient.head()).toBe(flaky.headSha);
    expect(flaky.writeCount).toBe(1);
  });

  it("a successful write advances the cached HEAD for later outages", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    await warm(resilient);
    const result = await resilient.writeFiles(WRITE);
    flaky.down = true;
    expect(await resilient.head()).toBe(result.sha);
    expect(resilient.storeStatus?.()).toBe("degraded");
  });

  it("propagates domain WikiErrors without degrading", async () => {
    const flaky = new FlakyStore();
    flaky.missing.add("Gone.md");
    const resilient = new ResilientStore(flaky);
    await resilient.head();
    await expect(resilient.readFile("Gone.md")).rejects.toBeInstanceOf(WikiError);
    await expect(resilient.readFile("Gone.md")).rejects.toMatchObject({ code: "not_found" });
    expect(resilient.storeStatus?.()).toBe("live");
    expect(resilient.isReadOnly).toBe(false);
  });

  it("clearCaches delegates to the inner store but keeps the snapshot", async () => {
    const flaky = new FlakyStore();
    const resilient = new ResilientStore(flaky);
    await warm(resilient);
    flaky.down = true;
    resilient.clearCaches?.();
    expect(flaky.clearCachesCalls).toBe(1);
    const home = await resilient.readFile("Home.md");
    expect(home.content).toContain("Home.md");
  });
});
