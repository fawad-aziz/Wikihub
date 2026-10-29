import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildTree, findPage, resolveRef, resolveRefPath, type PageNode } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "..", "..", "..", "fixtures", "sample-wiki");

function listMd(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith(".md")) out.push(relative(root, full).split(sep).join("/"));
    }
  };
  walk(root);
  return out;
}

function readOrders(root: string): Record<string, string> {
  const orders: Record<string, string> = {};
  const walk = (dir: string) => {
    const key = relative(root, dir).split(sep).join("/");
    const orderFile = join(dir, ".order");
    if (existsSync(orderFile)) orders[key] = readFileSync(orderFile, "utf8");
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory() && !entry.startsWith(".")) walk(full);
    }
  };
  walk(root);
  return orders;
}

describe("buildTree on the sample wiki", () => {
  it("matches the stored snapshot", () => {
    const snapshot = JSON.parse(
      readFileSync(join(here, "tree.snapshot.json"), "utf8"),
    ) as PageNode[];
    const tree = buildTree(listMd(fixture), readOrders(fixture));
    expect(tree).toEqual(snapshot);
  });
});

describe("buildTree edge cases", () => {
  it("sorts unlisted pages after listed ones and ignores missing order entries", () => {
    const tree = buildTree(["Zebra.md", "Apple.md"], { "": "Zebra\nGhost\n" });
    expect(tree.map((n) => n.name)).toEqual(["Zebra", "Apple"]);
  });
  it("excludes config and hidden files", () => {
    const tree = buildTree(["Home.md", "wikihub.config.json", ".hidden.md", ".order"], {
      "": "Home\n",
    });
    expect(tree.map((n) => n.name)).toEqual(["Home"]);
  });
  it("decodes titles from encoded names", () => {
    const tree = buildTree(["CI-%2D-Pipeline.md", "Vacation%3A-Policy.md"], { "": "" });
    const titles = tree.map((n) => n.title).sort();
    expect(titles).toEqual(["CI - Pipeline", "Vacation: Policy"]);
  });
});

describe("findPage / resolveRef", () => {
  const tree = buildTree(
    [
      "Home.md",
      "Setup-Guide.md",
      "Setup-Guide/Windows.md",
      "Team-Handbook.md",
      "Team-Handbook/Onboarding.md",
    ],
    {
      "": "Home\nSetup-Guide\nTeam-Handbook",
      "Setup-Guide": "Windows",
      "Team-Handbook": "Onboarding",
    },
  );
  const redirects = { "12345": "/wiki/Home", "67890": "/wiki/Team-Handbook/Onboarding" };

  it("finds nested pages by path", () => {
    expect(findPage(tree, "Setup-Guide/Windows")?.title).toBe("Windows");
    expect(findPage(tree, "Nope")).toBeNull();
  });
  it("resolves /wiki/ paths, relative paths, and page ids", () => {
    expect(resolveRefPath("/wiki/Setup-Guide", redirects)).toBe("Setup-Guide");
    expect(resolveRefPath("Setup-Guide/Windows.md", redirects)).toBe("Setup-Guide/Windows");
    expect(resolveRefPath("12345", redirects)).toBe("Home");
    expect(resolveRef("67890", tree, redirects)?.path).toBe("Team-Handbook/Onboarding");
  });
  it("resolves a decoded title when the path form is not a file", () => {
    expect(resolveRef("Team Handbook", tree, redirects)?.path).toBe("Team-Handbook");
  });
});
