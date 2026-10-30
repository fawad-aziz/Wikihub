// M15: the search box renders highlighted snippets from /api/search (FR-11).
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchBox } from "../src/components/SearchBox";

const searchResponse = (results: unknown[]) => ({
  ok: true,
  json: async () => ({ q: "pipeline", results }),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SearchBox", () => {
  it("queries /api/search and renders highlighted snippets", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      searchResponse([
        {
          path: "CI-%2D-Pipeline",
          title: "CI - Pipeline",
          titleMatch: true,
          snippet: "The <mark>pipeline</mark> runs verify on every pull request.",
        },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchBox />);
    const input = screen.getByLabelText("Search the wiki");
    fireEvent.change(input, { target: { value: "pipeline" } });
    fireEvent.submit(input.closest("form")!);
    const link = await screen.findByRole("link", { name: "CI - Pipeline" });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/search?q=pipeline"),
      expect.anything(),
    );
    expect(link).toHaveAttribute("href", "/wiki/CI%20-%20Pipeline");
    const mark = screen.getByText("pipeline");
    expect(mark.tagName).toBe("MARK");
  });

  it("shows a message when there are no results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(searchResponse([])));
    render(<SearchBox />);
    fireEvent.change(screen.getByLabelText("Search the wiki"), { target: { value: "zzz" } });
    fireEvent.submit(screen.getByLabelText("Search the wiki").closest("form")!);
    expect(await screen.findByText("No results")).toBeTruthy();
  });
});
