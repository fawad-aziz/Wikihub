import { describe, it, expect } from "vitest";
import {
  parseOrder,
  serializeOrder,
  insertIntoOrder,
  removeFromOrder,
  moveInOrder,
} from "../src/index.js";

describe("parseOrder", () => {
  it("splits CRLF, trims, drops blanks, and dedupes keeping the first", () => {
    expect(parseOrder("Home\r\n\r\n  Setup-Guide  \r\nHome\r\nCI-%2D-Pipeline")).toEqual([
      "Home",
      "Setup-Guide",
      "CI-%2D-Pipeline",
    ]);
  });
  it("handles lone LF and CR line endings", () => {
    expect(parseOrder("A\nB\rC")).toEqual(["A", "B", "C"]);
  });
  it("returns an empty list for empty input", () => {
    expect(parseOrder("")).toEqual([]);
  });
});

describe("serializeOrder", () => {
  it("joins with LF and a trailing newline", () => {
    expect(serializeOrder(["A", "B"])).toBe("A\nB\n");
  });
  it("returns an empty string for an empty list", () => {
    expect(serializeOrder([])).toBe("");
  });
});

describe("insertIntoOrder", () => {
  it("leaves the list unchanged when the name is already present", () => {
    expect(insertIntoOrder(["A", "B"], "B", "A")).toEqual(["A", "B"]);
  });
  it("inserts right after a known entry", () => {
    expect(insertIntoOrder(["A", "B"], "X", "A")).toEqual(["A", "X", "B"]);
  });
  it("appends when the after entry is unknown or omitted", () => {
    expect(insertIntoOrder(["A"], "X", "Z")).toEqual(["A", "X"]);
    expect(insertIntoOrder(["A"], "X")).toEqual(["A", "X"]);
  });
});

describe("removeFromOrder", () => {
  it("removes a name", () => {
    expect(removeFromOrder(["A", "B", "C"], "B")).toEqual(["A", "C"]);
  });
  it("is a no-op when the name is absent", () => {
    expect(removeFromOrder(["A"], "Z")).toEqual(["A"]);
  });
});

describe("moveInOrder", () => {
  it("moves a name to the given index", () => {
    expect(moveInOrder(["A", "B", "C"], "C", 0)).toEqual(["C", "A", "B"]);
  });
  it("clamps out-of-range indices", () => {
    expect(moveInOrder(["A", "B"], "B", 99)).toEqual(["A", "B"]);
    expect(moveInOrder(["A", "B"], "B", -5)).toEqual(["B", "A"]);
  });
  it("appends a name that is not present", () => {
    expect(moveInOrder(["A"], "Z", 0)).toEqual(["Z", "A"]);
  });
});
