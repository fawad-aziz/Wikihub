// M17: breadcrumbs for the current page (FR-21).
import { buildTree, type PageNode } from "@wikihub/core";
import { describe, expect, it } from "vitest";
import { breadcrumbs } from "../src/lib/page";

const root: PageNode[] = buildTree(["A.md", "A/B.md", "A/B/C.md", "A/B/C/D.md", "Z.md"], {
  "": "A\nZ\n",
});

describe("breadcrumbs", () => {
  it("is correct for a page three levels deep", () => {
    expect(breadcrumbs(root, "A/B/C/D")).toEqual([
      { title: "A", path: "A" },
      { title: "B", path: "A/B" },
      { title: "C", path: "A/B/C" },
      { title: "D", path: "A/B/C/D" },
    ]);
  });

  it("returns the page itself at the root and [] for unknown paths", () => {
    expect(breadcrumbs(root, "Z")).toEqual([{ title: "Z", path: "Z" }]);
    expect(breadcrumbs(root, "A/Nope")).toEqual([]);
  });
});
