import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PageNode } from "@wikihub/core";
import { MoveDialog } from "../src/components/MoveDialog";
import type { MoveArgs, MovePreview, PageActionResult } from "../src/lib/pageActions";

const tree: PageNode[] = [
  { name: "Home", title: "Home", path: "Home", children: [] },
  {
    name: "Setup-Guide",
    title: "Setup Guide",
    path: "Setup-Guide",
    children: [{ name: "Windows", title: "Windows", path: "Setup-Guide/Windows", children: [] }],
  },
];

const okMove: PageActionResult = { ok: true, path: "Getting-Started", sha: "s", commit: "c" };

function renderDialog(
  overrides: {
    onPreview?: (args: MoveArgs) => Promise<MovePreview>;
    onMove?: (args: MoveArgs) => Promise<PageActionResult>;
    onMoved?: (path: string) => void;
  } = {},
) {
  const onPreview =
    overrides.onPreview ??
    vi.fn().mockResolvedValue({
      ok: true,
      rewritten: 3,
      target: "Getting-Started",
    } satisfies MovePreview);
  const onMove = overrides.onMove ?? vi.fn().mockResolvedValue(okMove);
  const onMoved = overrides.onMoved ?? vi.fn();
  render(
    <MoveDialog
      pageTitle="Setup Guide"
      path="Setup-Guide"
      tree={tree}
      onPreview={onPreview}
      onMove={onMove}
      onMoved={onMoved}
    />,
  );
  return { onPreview, onMove, onMoved };
}

describe("MoveDialog", () => {
  it("shows the inbound-link rewrite count before confirming", async () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText("New title"), { target: { value: "Getting Started" } });
    expect(
      await screen.findByText("3 pages with inbound links will be updated."),
    ).toBeInTheDocument();
  });

  it("confirms the move with the destination and the new title", async () => {
    const { onMove, onMoved } = renderDialog();
    fireEvent.change(screen.getByLabelText("New title"), { target: { value: "Getting Started" } });
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "Home" } });
    fireEvent.click(screen.getByRole("button", { name: "Move page" }));
    await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1));
    expect(onMove).toHaveBeenCalledWith({
      ref: "Setup-Guide",
      to: "Home",
      title: "Getting Started",
    });
    expect(onMoved).toHaveBeenCalledWith("Getting-Started");
  });

  it("lists every page as a destination plus the wiki root", () => {
    renderDialog();
    const options = screen
      .getAllByRole("option")
      .map((option) => (option as HTMLOptionElement).value);
    expect(options).toContain("");
    expect(options).toContain("Setup-Guide/Windows");
  });

  it("shows the server reason when the move is refused", async () => {
    renderDialog({
      onMove: vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        reason: "A page with this title already exists under the chosen parent",
      } satisfies PageActionResult),
    });
    fireEvent.click(screen.getByRole("button", { name: "Move page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/already exists/i);
  });
});
