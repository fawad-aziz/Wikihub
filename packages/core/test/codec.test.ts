import { describe, expect, it } from "vitest";
import {
  MAX_TITLE_LENGTH,
  WikiError,
  fileNameToTitle,
  titleToFileName,
  validateTitle,
} from "../src/index.js";

describe("titleToFileName / fileNameToTitle (table-driven)", () => {
  const cases: Array<[string, string]> = [
    ["Setup Guide", "Setup-Guide"],
    ["CI - Pipeline", "CI-%2D-Pipeline"],
    ["Vacation: Policy", "Vacation%3A-Policy"],
    ["Tips & Tricks", "Tips-%26-Tricks"],
    ["A<B", "A%3CB"],
    ["A>B", "A%3EB"],
    ["A*B", "A%2AB"],
    ["A?B", "A%3FB"],
    ["A|B", "A%7CB"],
    ["A#B", "A%23B"],
    ['A"B', "A%22B"],
    ["100% done", "100%25-done"],
    ["Café München", "Café-München"],

    ["中 文 档", "中-文-档"],
  ];

  it.each(cases)("encodes %s", (title, expected) => {
    expect(titleToFileName(title)).toBe(expected);
  });

  it.each(cases)("decodes %s back to the original title", (title, name) => {
    expect(fileNameToTitle(name)).toBe(title);
  });
});

describe("validateTitle", () => {
  it("rejects empty titles", () => {
    expect(validateTitle("").reason).toBe("empty");
  });
  it("rejects over-long titles at the length limit", () => {
    expect(validateTitle("a".repeat(MAX_TITLE_LENGTH)).ok).toBe(true);
    expect(validateTitle("a".repeat(MAX_TITLE_LENGTH + 1)).reason).toBe("too_long");
  });
  it("rejects path separators", () => {
    expect(validateTitle("a/b").reason).toBe("path_separator");
    expect(validateTitle("a\\b").reason).toBe("path_separator");
  });
  it("rejects control characters", () => {
    expect(validateTitle("a\nb").reason).toBe("control_character");
  });
  it("rejects leading and trailing dots", () => {
    expect(validateTitle(".hidden").reason).toBe("leading_or_trailing_dot");
    expect(validateTitle("home.").reason).toBe("leading_or_trailing_dot");
    expect(validateTitle("..").reason).toBe("leading_or_trailing_dot");
  });
  it("rejects reserved names", () => {
    expect(validateTitle("redirects.json").reason).toBe("reserved_name");
    expect(validateTitle("wikihub.config.json").reason).toBe("reserved_name");
  });
  it("accepts ordinary and unicode titles", () => {
    expect(validateTitle("Release Notes").ok).toBe(true);
    expect(validateTitle("Café 2026").ok).toBe(true);
  });
});

it("invalid_title errors carry a reason string", () => {
  for (const bad of ["a/b", "\u0007bell", ".", "x".repeat(201)]) {
    try {
      titleToFileName(bad);
      throw new Error("expected titleToFileName to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(WikiError);
      expect((err as WikiError).code).toBe("invalid_title");
      expect(typeof (err as WikiError).details.reason).toBe("string");
    }
  }
});

// Deterministic PRNG so the property test is reproducible across machines.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it("round-trips 1,000 generated titles: fileNameToTitle(titleToFileName(t)) === t", () => {
  const alphabet = ["A", "z", "0", " ", "-", ":", "&", "#", "%", ".", "é", "中", "!"];
  const rng = mulberry32(42);
  let checked = 0;
  let i = 0;
  while (checked < 1000 && i < 20000) {
    i += 1;
    const len = 1 + Math.floor(rng() * 40);
    let title = Array.from(
      { length: len },
      () => alphabet[Math.floor(rng() * alphabet.length)],
    ).join("");
    if (title.startsWith(".") || title.endsWith(".")) title = "x" + title + "x";
    if (!validateTitle(title).ok) continue;
    checked += 1;
    expect(fileNameToTitle(titleToFileName(title))).toBe(title);
  }
  expect(checked).toBe(1000);
});
