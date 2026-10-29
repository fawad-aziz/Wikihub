import { describe, it, expect } from "vitest";
import { normalizeWikiPath, WikiError } from "../src/index.js";

function expectReason(input: string, reason: string): void {
  let caught: unknown;
  try {
    normalizeWikiPath(input);
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(WikiError);
  expect((caught as WikiError).code).toBe("forbidden");
  expect((caught as WikiError).details.reason).toBe(reason);
}

describe("normalizeWikiPath", () => {
  it("passes through a clean relative path", () => {
    expect(normalizeWikiPath("Setup-Guide/Windows")).toBe("Setup-Guide/Windows");
  });
  it("collapses '.' and empty segments", () => {
    expect(normalizeWikiPath("a/./b//c")).toBe("a/b/c");
  });
  it("rejects an empty path", () => expectReason("", "empty_path"));
  it("rejects backslashes", () => expectReason("a\\b", "backslash"));
  it("rejects absolute paths with a leading slash", () => expectReason("/abs", "absolute_path"));
  it("rejects drive-letter absolute paths", () => expectReason("C:/x", "absolute_path"));
  it("rejects path traversal", () => expectReason("a/../b", "path_traversal"));
  it("rejects a leading traversal", () => expectReason("../x", "path_traversal"));
  it("rejects the .git segment", () => expectReason(".git/config", "git_path"));
  it("rejects a path that normalizes to nothing", () => expectReason("././", "empty_path"));
});
