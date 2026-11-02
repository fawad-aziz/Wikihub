import { describe, it, expect } from "vitest";
import { diffSummary } from "../src/diffSummary.js";

const BASE = [
  "# Orders API",
  "",
  "The `GET /v1/orders/{id}` endpoint honors `orders.batch.size`.",
  "",
  "## Errors",
  "",
  "`ERR_SESSION_EXPIRED` aborts the batch.",
  "",
].join("\n");

describe("diffSummary", () => {
  it("no change is trivial with no sections", () => {
    const d = diffSummary(BASE, BASE);
    expect(d.changedSections).toEqual([]);
    expect(d.addedSections).toEqual([]);
    expect(d.removedSections).toEqual([]);
    expect(d.trivial).toBe(true);
  });

  it("a typo-sized fix is trivial and names the changed section", () => {
    const d = diffSummary(BASE, BASE.replace("honors", "hones"));
    expect(d.changedSections).toEqual(["Orders API"]);
    expect(d.trivial).toBe(true);
  });

  it("whitespace-only edits are trivial", () => {
    const d = diffSummary(BASE, BASE.replace("the batch.", "the batch.   \n"));
    expect(d.changedSections).toEqual(["Errors"]);
    expect(d.trivial).toBe(true);
  });

  it("adding a section is not trivial", () => {
    const after = BASE + "\n## Rollback\n\nRoll back with `deploy:rollback`.\n";
    const d = diffSummary(BASE, after);
    expect(d.addedSections).toEqual(["Rollback"]);
    expect(d.trivial).toBe(false);
  });

  it("removing a section is not trivial", () => {
    const before = BASE + "\n## Rollback\n\nRoll back with `deploy:rollback`.\n";
    const d = diffSummary(before, BASE);
    expect(d.removedSections).toEqual(["Rollback"]);
    expect(d.trivial).toBe(false);
  });

  it("a large rewrite of one section is not trivial", () => {
    const after = BASE.replace(
      "`ERR_SESSION_EXPIRED` aborts the batch.",
      "Sessions may expire for several reasons; the client should retry the batch once before surfacing the error to the user.",
    );
    const d = diffSummary(BASE, after);
    expect(d.changedSections).toEqual(["Errors"]);
    expect(d.trivial).toBe(false);
  });

  it("a brand-new page is not trivial", () => {
    const d = diffSummary("", BASE);
    expect(d.trivial).toBe(false);
    expect(d.addedSections).toContain("Orders API");
  });

  it("the hash is stable and changes with the content", () => {
    expect(diffSummary(BASE, BASE).hash).toBe(diffSummary(BASE, BASE).hash);
    expect(diffSummary(BASE, BASE + "x").hash).not.toBe(diffSummary(BASE, BASE).hash);
  });
});
