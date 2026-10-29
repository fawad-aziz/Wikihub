import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { PageRenderer } from "../src/components/PageRenderer";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

async function mocks() {
  const mermaid = (await import("mermaid")).default as unknown as { initialize: Mock; run: Mock };
  const katex = (await import("katex")).default as unknown as { render: Mock };
  return { mermaid, katex };
}

describe("PageRenderer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hydrates mermaid and math nodes", async () => {
    render(
      <PageRenderer
        html={
          '<h1>Diagrams</h1><div class="mermaid">graph TD\n A-->B</div>' +
          '<span class="wikihub-math wikihub-math-inline">a^2+b^2=c^2</span>'
        }
      />,
    );
    const { mermaid, katex } = await mocks();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ startOnLoad: false }),
    );
    await vi.waitFor(() => expect(katex.render).toHaveBeenCalledTimes(1));
    expect(katex.render).toHaveBeenCalledWith("a^2+b^2=c^2", expect.anything(), {
      displayMode: false,
      throwOnError: false,
    });
  });

  it("leaves plain HTML alone", async () => {
    render(<PageRenderer html="<p>Plain text</p>" />);
    const { mermaid, katex } = await mocks();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mermaid.run).not.toHaveBeenCalled();
    expect(katex.render).not.toHaveBeenCalled();
  });
});
