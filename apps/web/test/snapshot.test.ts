import type { ReadResult, WikiStore } from "@wikihub/storage";
import { describe, expect, it } from "vitest";
import { clearSnapshot, getSnapshot } from "../src/lib/snapshot";

interface FakeOptions {
  files: Record<string, string>;
  /** head() returns shas[call-1], repeating the last entry. */
  shas: string[];
}

function fakeStore(options: FakeOptions): {
  store: WikiStore;
  heads: () => number;
  reads: () => number;
} {
  let headCount = 0;
  let readCount = 0;
  const store = {
    capabilities: { pr: false } as const,
    storeStatus: () => "live" as const,
    head: async () => {
      headCount += 1;
      return options.shas[Math.min(headCount - 1, options.shas.length - 1)] ?? "";
    },
    listFiles: async () => Object.keys(options.files),
    readFile: async (filePath: string): Promise<ReadResult> => {
      readCount += 1;
      return { content: options.files[filePath] ?? "", sha: "s" };
    },
  } as unknown as WikiStore;
  return { store, heads: () => headCount, reads: () => readCount };
}

const FILES: Record<string, string> = { "Home.md": "# Home\n", ".order": "Home\n" };

describe("getSnapshot (M23)", () => {
  it("reuses the snapshot while HEAD does not move", async () => {
    clearSnapshot();
    const { store, reads } = fakeStore({ files: FILES, shas: ["a".repeat(40)] });
    const first = await getSnapshot(store);
    const again = await getSnapshot(store);
    expect(again).toBe(first);
    expect(reads()).toBe(2);
    expect(first.tree[0]?.title).toBe("Home");
  });

  it("rebuilds the snapshot when HEAD moves", async () => {
    clearSnapshot();
    const { store, reads } = fakeStore({ files: FILES, shas: ["a".repeat(40), "b".repeat(40)] });
    const first = await getSnapshot(store);
    const second = await getSnapshot(store);
    expect(second).not.toBe(first);
    expect(reads()).toBe(4);
  });

  it("clearSnapshot forces a rebuild even at the same HEAD", async () => {
    clearSnapshot();
    const { store, reads } = fakeStore({ files: FILES, shas: ["c".repeat(40)] });
    const first = await getSnapshot(store);
    clearSnapshot();
    const second = await getSnapshot(store);
    expect(second).not.toBe(first);
    expect(reads()).toBe(4);
  });
});
