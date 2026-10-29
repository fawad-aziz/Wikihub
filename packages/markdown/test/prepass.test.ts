import { describe, it, expect } from "vitest";
import { prepass } from "../src/index.js";

describe("prepass", () => {
  it("converts block math to a placeholder div", () => {
    expect(prepass("$$\na + b\n$$")).toBe(
      '<div class="wikihub-math wikihub-math-block">a + b</div>',
    );
  });
  it("converts inline math to a placeholder span", () => {
    expect(prepass("$E = mc^2$")).toBe(
      '<span class="wikihub-math wikihub-math-inline">E = mc^2</span>',
    );
  });
  it("moves image sizes into a wikihub-size title", () => {
    expect(prepass("![alt](/.attachments/x.png =500x300)")).toBe(
      '![alt](/.attachments/x.png "wikihub-size:500x300")',
    );
    expect(prepass("![a](b.png =480)")).toBe('![a](b.png "wikihub-size:480")');
  });
  it("leaves fenced code untouched", () => {
    const src = "```\n$x$ and =480\n```";
    expect(prepass(src)).toBe(src);
  });
  it("leaves inline code spans untouched", () => {
    expect(prepass("use `$x$` here")).toBe("use `$x$` here");
  });
});
