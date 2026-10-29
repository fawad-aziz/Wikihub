import { describe, it, expect } from "vitest";
import type { WikiStore } from "./types.js";

/**
 * A reusable contract suite (PRD M4) that any WikiStore implementation must
 * pass. Each test constructs a fresh store via `make()`.
 */
export function storeContract(name: string, make: () => WikiStore): void {
  describe(`${name} contract`, () => {
    it("lists files and reads content with a 40-hex blob sha", async () => {
      const store = make();
      const files = await store.listFiles();
      expect(files).toContain("Home.md");
      expect(files).toContain("Setup-Guide/Windows.md");
      const home = await store.readFile("Home.md");
      expect(home.content).toContain("Home");
      expect(home.sha).toMatch(/^[0-9a-f]{40}$/);
    });

    it("returns not_found for a missing file", async () => {
      const store = make();
      await expect(store.readFile("Nope.md")).rejects.toMatchObject({ code: "not_found" });
    });

    it("applies a multi-file write as a single commit with author and message", async () => {
      const store = make();
      const base = await store.head();
      const res = await store.writeFiles({
        baseSha: base,
        writes: { "New-Page.md": "# New\n", "Setup-Guide/Extra.md": "# Extra\n" },
        deletes: [],
        message: "Add pages",
        author: { name: "Alice", email: "alice@x.io" },
      });
      expect(res.commit).toMatch(/^[0-9a-f]{40}$/);
      const files = await store.listFiles();
      expect(files).toContain("New-Page.md");
      expect(files).toContain("Setup-Guide/Extra.md");
      const log = await store.log({ limit: 1 });
      expect(log).toHaveLength(1);
      expect(log[0]!.message).toBe("Add pages");
      expect(log[0]!.author).toEqual({ name: "Alice", email: "alice@x.io" });
    });

    it("conflicts when the base sha is stale", async () => {
      const store = make();
      const base = await store.head();
      await store.writeFiles({
        baseSha: base,
        writes: { "Bump.md": "1\n" },
        deletes: [],
        message: "bump",
        author: { name: "A", email: "a@x" },
      });
      await expect(
        store.writeFiles({
          baseSha: base,
          writes: { "Bump.md": "2\n" },
          deletes: [],
          message: "stale",
          author: { name: "A", email: "a@x" },
        }),
      ).rejects.toMatchObject({ code: "conflict" });
    });

    it("rejects an atomic change if any path is invalid, writing nothing", async () => {
      const store = make();
      const base = await store.head();
      const before = await store.listFiles();
      await expect(
        store.writeFiles({
          baseSha: base,
          writes: { "../escape.md": "x\n", "Ok.md": "y\n" },
          deletes: [],
          message: "bad",
          author: { name: "A", email: "a@x" },
        }),
      ).rejects.toMatchObject({ code: "forbidden" });
      expect(await store.listFiles()).toEqual(before);
      expect(await store.head()).toBe(base);
    });

    it("deletes files in a single commit", async () => {
      const store = make();
      const base = await store.head();
      await store.writeFiles({
        baseSha: base,
        writes: { "Temp.md": "t\n" },
        deletes: [],
        message: "add temp",
        author: { name: "A", email: "a@x" },
      });
      const base2 = await store.head();
      const res = await store.deleteFiles(["Temp.md"], {
        baseSha: base2,
        message: "delete temp",
        author: { name: "A", email: "a@x" },
      });
      expect(res.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(await store.listFiles()).not.toContain("Temp.md");
    });

    it("exposes readBinary and readFileAt", async () => {
      const store = make();
      const sha = await store.head();
      expect(await store.readBinary("Home.md")).not.toBeNull();
      expect(await store.readFileAt("Home.md", sha)).toContain("Home");
      expect(await store.readFileAt("Missing.md", sha)).toBeNull();
    });

    it("writes binary files via binaryWrites and reads them back byte-exact", async () => {
      const store = make();
      const base = await store.head();
      const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 0, 255, 130, 42]);
      const res = await store.writeFiles({
        baseSha: base,
        writes: {},
        binaryWrites: { ".attachments/contract-img.png": bytes },
        deletes: [],
        message: "Add attachment",
        author: { name: "Alice", email: "alice@x.io" },
      });
      expect(res.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(await store.listFiles()).toContain(".attachments/contract-img.png");
      const read = await store.readBinary(".attachments/contract-img.png");
      expect(read).not.toBeNull();
      expect(Array.from(read!)).toEqual(Array.from(bytes));
    });
  });
}
