import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "../src/components/MarkdownEditor";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <MarkdownEditor value={value} onChange={setValue} />;
}

async function flush() {
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
}

describe("MarkdownEditor toolbar", () => {
  it("wraps the selection with bold markers and reselects it", async () => {
    render(<Harness initial="make this stand out" />);
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    textarea.setSelectionRange(5, 9);
    fireEvent.click(screen.getByRole("button", { name: /bold/i }));
    await flush();
    expect(textarea.value).toBe("make **this** stand out");
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([7, 11]);
  });

  it("inserts placeholder text, selected, when nothing is selected", async () => {
    render(<Harness initial="abc" />);
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    textarea.setSelectionRange(3, 3);
    fireEvent.click(screen.getByRole("button", { name: /italic/i }));
    await flush();
    expect(textarea.value).toBe("abc*italic*");
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([4, 10]);
  });

  it("turns the selected line into a heading in place", async () => {
    render(<Harness initial="intro" />);
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: /heading 2/i }));
    await flush();
    expect(textarea.value).toBe("## intro");
  });

  it("numbers every selected line for a numbered list", async () => {
    render(<Harness initial={"one\ntwo"} />);
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 7);
    fireEvent.click(screen.getByRole("button", { name: /numbered list/i }));
    await flush();
    expect(textarea.value).toBe("1. one\n2. two");
  });

  it("inserts a table template at the caret", async () => {
    render(<Harness />);
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole("button", { name: /table/i }));
    await flush();
    expect(textarea.value).toContain("| Column A | Column B |\n| --- | --- |\n|  |  |");
  });
});
