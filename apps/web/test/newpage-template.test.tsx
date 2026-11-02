import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PageNode } from "@wikihub/core";
import { NewPage } from "../src/components/NewPage";
import type { ActionResult } from "../src/lib/actions";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

const tree: PageNode[] = [{ name: "Home", title: "Home", path: "Home", children: [] }];

const okResult: ActionResult = { ok: true, path: "Home", sha: "s", commit: "c" };

function renderNewPage() {
  const onCreate = vi.fn().mockResolvedValue(okResult);
  const onCreated = vi.fn();
  render(
    <NewPage tree={tree} parentPath="" parentTitle="" onCreate={onCreate} onCreated={onCreated} />,
  );
  return { onCreate, onCreated };
}

describe("NewPage template picker (M24)", () => {
  it("lists blank plus the four IA-01 templates", () => {
    renderNewPage();
    const select = screen.getByLabelText("Template") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      "Blank",
      "Feature",
      "Supportability",
      "Bug report",
      "API change",
    ]);
  });

  it("inserts the chosen template into the editor", () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "feature" } });
    const source = (screen.getByLabelText("Markdown source") as HTMLTextAreaElement).value;
    expect(source.startsWith("---\ntemplate: feature\n")).toBe(true);
    expect(source).toContain("# Feature name");
  });

  it("creates the page with the template content", async () => {
    const { onCreate } = renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Feature" } });
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "api-change" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const args = onCreate.mock.calls[0]![0] as { parent: string; title: string; content: string };
    expect(args.content.startsWith("---\ntemplate: api-change\n")).toBe(true);
    expect(args.title).toBe("My Feature");
  });

  it("selecting blank does not wipe existing content", () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "bug" } });
    fireEvent.change(screen.getByLabelText("Template"), { target: { value: "" } });
    const source = (screen.getByLabelText("Markdown source") as HTMLTextAreaElement).value;
    expect(source).toContain("template: bug");
  });
});
