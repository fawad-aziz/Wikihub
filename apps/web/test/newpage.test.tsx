import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PageNode } from "@wikihub/core";
import { NewPage } from "../src/components/NewPage";
import type { ActionResult } from "../src/lib/actions";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

const tree: PageNode[] = [
  { name: "Home", title: "Home", path: "Home", children: [] },
  {
    name: "Setup-Guide",
    title: "Setup Guide",
    path: "Setup-Guide",
    children: [{ name: "Windows", title: "Windows", path: "Setup-Guide/Windows", children: [] }],
  },
];

const okResult: ActionResult = {
  ok: true,
  path: "Setup-Guide/My-Page",
  sha: "s",
  commit: "c",
};

function renderNewPage(
  overrides: {
    onCreate?: (args: { parent: string; title: string; content: string }) => Promise<ActionResult>;
    onCreated?: (path: string) => void;
  } = {},
) {
  const onCreate = overrides.onCreate ?? vi.fn().mockResolvedValue(okResult);
  const onCreated = overrides.onCreated ?? vi.fn();
  const utils = render(
    <NewPage
      tree={tree}
      parentPath="Setup-Guide"
      parentTitle="Setup Guide"
      onCreate={onCreate}
      onCreated={onCreated}
    />,
  );
  return { ...utils, onCreate, onCreated };
}

describe("NewPage", () => {
  it("shows a validation error and does not call onCreate for a path separator", async () => {
    const { onCreate } = renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Bad/Title" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid title");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("rejects an empty title", async () => {
    const { onCreate } = renderNewPage();
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid title");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("rejects a reserved name", async () => {
    const { onCreate } = renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: ".order" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid title");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("creates the page with the chosen parent and content", async () => {
    const { onCreate, onCreated } = renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Page" } });
    fireEvent.change(screen.getByLabelText("Markdown source"), {
      target: { value: "# My Page" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      parent: "Setup-Guide",
      title: "My Page",
      content: "# My Page",
    });
    expect(onCreated).toHaveBeenCalledWith("Setup-Guide/My-Page");
  });

  it("defaults the parent picker to the given parent and lists the tree", () => {
    renderNewPage();
    const select = screen.getByLabelText("Parent page") as HTMLSelectElement;
    expect(select.value).toBe("Setup-Guide");
    const options = screen
      .getAllByRole("option")
      .map((option) => (option as HTMLOptionElement).value);
    expect(options).toContain("");
    expect(options).toContain("Setup-Guide/Windows");
  });

  it("honours a changed parent", async () => {
    const { onCreate } = renderNewPage();
    const select = screen.getByLabelText("Parent page") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "Setup-Guide/Windows" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Page" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ parent: "Setup-Guide/Windows" }),
    );
  });

  it("shows the server reason when the page already exists", async () => {
    const onCreate = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      reason: "A page with this title already exists under the chosen parent",
    } satisfies ActionResult);
    renderNewPage({ onCreate });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Home" } });
    fireEvent.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/already exists/i);
  });

  it("focuses the title field on mount", () => {
    renderNewPage();
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("shows a live hint while the title contains a path separator", () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Bad/Title" } });
    expect(screen.getByText(/path separator/i)).toBeInTheDocument();
  });

  it("shows a live character counter while typing", () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Page" } });
    expect(screen.getByText("7 / 200")).toBeInTheDocument();
  });

  it("previews the file name the page will be created with", () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Page" } });
    expect(screen.getByText("Setup-Guide/My-Page.md")).toBeInTheDocument();
  });

  it("links Cancel back to the parent page", () => {
    renderNewPage();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/wiki/Setup%20Guide",
    );
  });

  it("creates the page when Enter is pressed in the title field", async () => {
    const { onCreate } = renderNewPage();
    const input = screen.getByLabelText("Title");
    fireEvent.change(input, { target: { value: "My Page" } });
    fireEvent.submit(input.closest("form") as Element);
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  });

  it("inserts the title as a heading into an empty editor", async () => {
    renderNewPage();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My Page" } });
    fireEvent.click(screen.getByRole("button", { name: "Insert heading" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Markdown source")).toHaveValue("# My Page\n"),
    );
  });
});
