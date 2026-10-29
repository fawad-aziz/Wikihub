import { describe, it, expect } from "vitest";
import {
  flagBool,
  flagInt,
  flagString,
  flagStringOpt,
  parseArgs,
  UsageError,
} from "../src/args.js";

describe("parseArgs", () => {
  it("parses a bare command", () => {
    const p = parseArgs(["tree"]);
    expect(p.command).toBe("tree");
    expect(p.positional).toEqual([]);
    expect(p.flags.size).toBe(0);
  });

  it("parses --flag value and --flag=value", () => {
    expect(parseArgs(["read", "X", "--wiki", "docs"]).flags).toEqual(new Map([["wiki", "docs"]]));
    expect(parseArgs(["read", "X", "--wiki=docs"]).flags).toEqual(new Map([["wiki", "docs"]]));
  });

  it("parses -flag value and -flag=value", () => {
    expect(parseArgs(["tree", "-depth", "2"]).flags).toEqual(new Map([["depth", "2"]]));
    expect(parseArgs(["tree", "-depth=2"]).flags).toEqual(new Map([["depth", "2"]]));
  });

  it("treats a flag followed by another flag as a boolean", () => {
    const p = parseArgs(["create", "--title", "--json"]);
    expect(p.flags.get("title")).toBe(true);
    expect(p.flags.get("json")).toBe(true);
  });

  it("collects positionals after the command", () => {
    const p = parseArgs(["update", "Release-Notes", "--if-sha", "abc"]);
    expect(p.positional).toEqual(["Release-Notes"]);
  });

  it("sends tokens after -- to positionals", () => {
    const p = parseArgs(["read", "--", "--not-a-flag"]);
    expect(p.positional).toEqual(["--not-a-flag"]);
  });

  it("throws on invalid flag names", () => {
    expect(() => parseArgs(["tree", "--1bad"])).toThrow(UsageError);
    expect(() => parseArgs(["tree", "--=x"])).toThrow(UsageError);
  });
});

describe("flag helpers", () => {
  it("flagString requires a string value", () => {
    const flags = new Map<string, string | boolean>([
      ["title", "A"],
      ["pr", true],
    ]);
    expect(flagString(flags, "title")).toBe("A");
    expect(() => flagString(flags, "pr")).toThrow(UsageError);
    expect(() => flagString(flags, "nope")).toThrow(UsageError);
  });

  it("flagBool is true only for bare booleans", () => {
    const flags = new Map<string, string | boolean>([
      ["a", true],
      ["b", "yes"],
    ]);
    expect(flagBool(flags, "a")).toBe(true);
    expect(flagBool(flags, "b")).toBe(false);
    expect(flagBool(flags, "c")).toBe(false);
  });

  it("flagInt validates positive integers", () => {
    const flags = new Map<string, string | boolean>([
      ["depth", "3"],
      ["bad", "x"],
      ["neg", "0"],
    ]);
    expect(flagInt(flags, "depth")).toBe(3);
    expect(flagInt(flags, "missing")).toBeUndefined();
    expect(() => flagInt(flags, "bad")).toThrow(UsageError);
    expect(() => flagInt(flags, "neg")).toThrow(UsageError);
  });

  it("flagStringOpt returns undefined for booleans and missing flags", () => {
    const flags = new Map<string, string | boolean>([
      ["json", true],
      ["p", "x"],
    ]);
    expect(flagStringOpt(flags, "json")).toBeUndefined();
    expect(flagStringOpt(flags, "p")).toBe("x");
  });
});
