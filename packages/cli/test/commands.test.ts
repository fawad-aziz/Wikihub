import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli, git, jsonOf, rmTree, seedWiki, type CliResult } from "./helpers.js";

interface TreeJson {
  path: string | null;
  title: string | null;
  children: TreeJson[];
}

const treeOf = (result: CliResult): TreeJson => jsonOf(result) as unknown as TreeJson;

let fixtureRepo: string;
let workRepo: string;

beforeAll(() => {
  fixtureRepo = seedWiki();
  workRepo = seedWiki();
});

afterAll(() => {
  rmTree(fixtureRepo);
  rmTree(workRepo);
});

describe("wikihub tree (M7)", () => {
  it("lists the full tree in .order sequence, unlisted pages last", async () => {
    const root = treeOf(await cli(["tree", "--json"], fixtureRepo));
    expect(root.path).toBeNull();
    expect(root.title).toBeNull();
    expect(root.children.map((c) => c.path)).toEqual([
      "Home",
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "FAQ",
      "Tips-%26-Tricks",
      "Old-Notes",
    ]);
    expect(root.children.map((c) => c.title)).toEqual([
      "Home",
      "Setup Guide",
      "CI - Pipeline",
      "Team Handbook",
      "Release Notes",
      "Architecture Overview",
      "QA Checklist",
      "FAQ",
      "Tips & Tricks",
      "Old Notes",
    ]);
  });

  it("nests children in their folder .order", async () => {
    const root = treeOf(await cli(["tree", "--json"], fixtureRepo));
    const setup = root.children.find((c) => c.path === "Setup-Guide")!;
    expect(setup.children.map((c) => c.path)).toEqual([
      "Setup-Guide/Windows",
      "Setup-Guide/Linux",
      "Setup-Guide/Tools",
    ]);
    const home = root.children.find((c) => c.path === "Home")!;
    expect(home.children).toEqual([]);
  });

  it("restricts to a subtree by decoded title", async () => {
    const root = treeOf(await cli(["tree", "--path", "Team Handbook", "--json"], fixtureRepo));
    expect(root.path).toBe("Team-Handbook");
    expect(root.title).toBe("Team Handbook");
    expect(root.children.map((c) => c.path)).toEqual([
      "Team-Handbook/Onboarding",
      "Team-Handbook/Meetings",
      "Team-Handbook/Vacation%3A-Policy",
      "Team-Handbook/Code-Review",
    ]);
    const vacation = root.children.find((c) => c.path === "Team-Handbook/Vacation%3A-Policy")!;
    expect(vacation.title).toBe("Vacation: Policy");
  });

  it("truncates with -depth", async () => {
    const root = treeOf(await cli(["tree", "-depth", "1", "--json"], fixtureRepo));
    expect(root.children).toHaveLength(10);
    for (const child of root.children) expect(child.children).toEqual([]);
  });

  it("reports not_found for an unknown subtree", async () => {
    const result = await cli(["tree", "--path", "Nope", "--json"], fixtureRepo);
    expect(result.code).toBe(1);
    expect(jsonOf(result)).toMatchObject({ error: "not_found" });
  });
});

describe("wikihub read (M7)", () => {
  it("reads by path, with content, blob sha and children", async () => {
    const json = jsonOf(await cli(["read", "Home", "--json"], fixtureRepo));
    expect(json.path).toBe("Home");
    expect(json.title).toBe("Home");
    expect(String(json.content)).toContain("Welcome");
    expect(String(json.sha)).toMatch(/^[0-9a-f]{40}$/);
    expect(json.children).toEqual([]);
  });

  it("reads by decoded title", async () => {
    const json = jsonOf(await cli(["read", "Setup Guide", "--json"], fixtureRepo));
    expect(json.path).toBe("Setup-Guide");
    const kids = json.children as Array<{ path: string }>;
    expect(kids.map((c) => c.path)).toEqual([
      "Setup-Guide/Windows",
      "Setup-Guide/Linux",
      "Setup-Guide/Tools",
    ]);
  });

  it("reads by pageId and by ADO deep link", async () => {
    expect(
      (jsonOf(await cli(["read", "12345", "--json"], fixtureRepo)) as { path: string }).path,
    ).toBe("Home");
    const byUrl = jsonOf(
      await cli(
        [
          "read",
          "https://dev.azure.com/acme/contoso/_wiki/wikis/Contoso.wiki?pageId=67890",
          "--json",
        ],
        fixtureRepo,
      ),
    );
    expect(byUrl.path).toBe("Team-Handbook/Onboarding");
  });

  it("reports not_found for an unknown ref", async () => {
    const result = await cli(["read", "Nope", "--json"], fixtureRepo);
    expect(result.code).toBe(1);
    expect(jsonOf(result)).toMatchObject({ error: "not_found", details: { path: "Nope" } });
  });
});

describe("wikihub lint (M7)", () => {
  it("finds exactly the two known warnings in the sample wiki", async () => {
    const result = await cli(["lint", "--json"], fixtureRepo);
    expect(result.code).toBe(0);
    const json = jsonOf(result);
    expect(json.errors).toBe(0);
    expect(json.warnings).toBe(2);
    expect(json.ok).toBe(true);
    const issues = json.issues as Array<{ rule: string; severity: string; path: string }>;
    expect(issues.map((i) => [i.rule, i.severity, i.path])).toEqual([
      ["orphan-attachment", "warning", ".attachments/orphan-attachment.txt"],
      ["orphan-page", "warning", "Old-Notes"],
    ]);
  });

  it("fails with exit 7 on broken links", async () => {
    writeFileSync(
      join(workRepo, "Broken.md"),
      "# Broken\n\nSee [Missing Page](Missing-Page.md) and the legacy\n<https://dev.azure.com/acme/contoso/_wiki/wikis/Contoso.wiki?pageId=99999> for context.\n",
    );
    git(workRepo, "add", "Broken.md");
    git(workRepo, "commit", "-m", "Plant broken links");
    const result = await cli(["lint", "--json"], workRepo);
    expect(result.code).toBe(7);
    const json = jsonOf(result);
    expect(json.errors).toBe(2);
    expect(json.warnings).toBe(3);
    const details = (json.issues as Array<{ rule: string; detail?: string }>)
      .filter((i) => i.rule === "broken-link")
      .map((i) => i.detail)
      .sort();
    expect(details).toEqual(["99999", "Missing-Page.md"]);
  });
});

describe("CLI usage and errors (M7)", () => {
  it("prints help for no command and for help", async () => {
    expect((await cli([], fixtureRepo)).code).toBe(6);
    const result = await cli(["help"], fixtureRepo);
    expect(result.code).toBe(0);
    expect(result.out.join("\n")).toContain("Usage: wikihub <command>");
  });

  it("exits 6 on an unknown command", async () => {
    const result = await cli(["frobnicate"], fixtureRepo);
    expect(result.code).toBe(6);
    expect(result.err.join("\n")).toContain('Unknown command "frobnicate"');
  });

  it("exits 6 on missing required flags", async () => {
    const result = await cli(["create", "--parent", "Home"], fixtureRepo);
    expect(result.code).toBe(6);
    expect(result.err.join("\n")).toContain("Missing required flag --title");
  });
});
