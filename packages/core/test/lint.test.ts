import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { lintWiki, parseOrder, type LintInput, type LintIssue } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "..", "..", "..", "fixtures", "sample-wiki");

function input(
  pages: Record<string, string>,
  orders: Record<string, string[]>,
  attachments: string[] = [],
  redirects: Record<string, string> = {},
): LintInput {
  return { pages, orders, attachments, redirects };
}

function rules(issues: LintIssue[]): string[] {
  return issues.map((i) => i.rule);
}

describe("lintWiki clean input", () => {
  it("finds no issues on a consistent wiki", () => {
    const report = lintWiki(
      input(
        {
          Home: "Start at [Guide](Setup-Guide.md) or [abs](/wiki/Setup-Guide).\n![d](/.attachments/d.png =480)\n",
          "Setup-Guide": "Back [home](../Home.md).\n",
          "Setup-Guide/Windows": "See [Linux](Linux.md) and [Tools](Tools.md).\n",
          "Setup-Guide/Linux": "# Linux\n",
          "Setup-Guide/Tools": "# Tools\n",
        },
        { "": ["Home", "Setup-Guide"], "Setup-Guide": ["Windows", "Linux", "Tools"] },
        [".attachments/d.png"],
      ),
    );
    expect(report.issues).toEqual([]);
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(0);
  });
});

describe("lintWiki rules", () => {
  it("bad-naming: file and folder names must round-trip", () => {
    const report = lintWiki(
      input({ "A-%2": "# x\n", "Good%2DName/Bad%2": "# y\n" }, { "": ["A-%2", "Good%2DName"] }),
    );
    const bad = report.issues.filter((i) => i.rule === "bad-naming");
    expect(bad).toHaveLength(2);
    expect(bad[0]!.detail).toBe("A-%2");
    expect(bad[1]!.detail).toBe("Bad%2");
    expect(report.errors).toBe(2);
  });

  it("order-entry-missing-file: warns on ghost entries", () => {
    const report = lintWiki(input({}, { "": ["Ghost", "Phantom"] }));
    expect(rules(report.issues)).toEqual(["order-entry-missing-file", "order-entry-missing-file"]);
    expect(report.warnings).toBe(2);
  });

  it("orphan-page: warns on pages missing from .order", () => {
    const report = lintWiki(input({ Home: "# h\n", Stray: "# s\n" }, { "": ["Home"] }));
    const orphans = report.issues.filter((i) => i.rule === "orphan-page");
    expect(orphans.map((i) => i.path)).toEqual(["Stray"]);
  });

  it("broken-link: wiki-absolute, relative and pageId links", () => {
    const report = lintWiki(
      input(
        {
          Home: "a [x](/wiki/Ghost.md) b [y](Nope/Here.md) c [l](https://dev.azure.com/o/p/_wiki/wikis/W.wiki?pageId=42)\n",
        },
        { "": ["Home"] },
        [],
        { "42": "/wiki/Missing-Page" },
      ),
    );
    const broken = report.issues.filter((i) => i.rule === "broken-link");
    expect(broken.map((i) => i.detail)).toEqual([
      "/wiki/Ghost.md",
      "Nope/Here.md",
      "/wiki/Missing-Page",
    ]);
    expect(report.errors).toBe(3);
  });

  it("broken-link: pageId without a redirect entry", () => {
    const report = lintWiki(input({ Home: "[l](?pageId=7)\n" }, { "": ["Home"] }));
    const broken = report.issues.filter((i) => i.rule === "broken-link");
    expect(broken).toHaveLength(1);
    expect(broken[0]!.detail).toBe("7");
  });

  it("links to pages by decoded title still resolve", () => {
    const report = lintWiki(
      input(
        { "Setup-Guide": "# x\n", Home: "[g](Setup Guide.md)\n" },
        { "": ["Home", "Setup-Guide"] },
      ),
    );
    expect(rules(report.issues)).toEqual([]);
  });

  it("missing-attachment: absolute and relative attachment links", () => {
    const report = lintWiki(
      input(
        {
          Home: "![a](/.attachments/nope.png)\n",
          "Sub/Deep": "![b](../../.attachments/also-missing.png =300)\n",
        },
        { "": ["Home", "Sub"], Sub: ["Deep"] },
      ),
    );
    const missing = report.issues.filter((i) => i.rule === "missing-attachment");
    expect(missing.map((i) => i.path).sort()).toEqual(["Home", "Sub/Deep"]);
    expect(report.errors).toBe(2);
  });

  it("orphan-attachment: warns on unreferenced files", () => {
    const report = lintWiki(
      input({ Home: "![k](/.attachments/kept.png)\n" }, { "": ["Home"] }, [
        ".attachments/kept.png",
        ".attachments/loose.txt",
      ]),
    );
    const orphans = report.issues.filter((i) => i.rule === "orphan-attachment");
    expect(orphans.map((i) => i.path)).toEqual([".attachments/loose.txt"]);
  });

  it("sorts issues deterministically", () => {
    const a = lintWiki(
      input({ Zebra: "[x](/wiki/A.md)\n", Apple: "[y](/wiki/B.md)\n" }, { "": ["Zebra", "Apple"] }),
    );
    expect(a.issues.map((i) => i.path)).toEqual(["Apple", "Zebra"]);
  });
});

describe("lintWiki on the sample-wiki fixture", () => {
  function fixtureInput(): LintInput {
    const pages: Record<string, string> = {};
    const orders: Record<string, string[]> = {};
    const attachments: string[] = [];
    const walk = (dir: string) => {
      const key = relative(fixture, dir).split(sep).join("/");
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== ".git") walk(full);
          continue;
        }
        const content = readFileSync(full, "utf8");
        const rel = key === "" ? entry : `${key}/${entry}`;
        if (rel === "redirects.json") continue;
        if (rel.endsWith(".order")) orders[key === "" ? "" : key] = parseOrder(content);
        else if (rel.startsWith(".attachments/")) attachments.push(rel);
        else if (rel.endsWith(".md")) pages[rel.slice(0, -3)] = content;
      }
    };
    walk(fixture);
    const redirects = existsSync(join(fixture, "redirects.json"))
      ? (JSON.parse(readFileSync(join(fixture, "redirects.json"), "utf8")) as Record<
          string,
          string
        >)
      : {};
    return { pages, orders, attachments, redirects };
  }

  it("reports exactly the two planted warnings", () => {
    const report = lintWiki(fixtureInput());
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(2);
    expect(report.issues).toEqual([
      {
        rule: "orphan-attachment",
        severity: "warning",
        path: ".attachments/orphan-attachment.txt",
        message: "Attachment is not referenced by any page",
        detail: ".attachments/orphan-attachment.txt",
      },
      {
        rule: "orphan-page",
        severity: "warning",
        path: "Old-Notes",
        message: "Page is not listed in the .order of its folder",
      },
    ]);
  });
});
