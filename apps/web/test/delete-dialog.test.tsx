import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DeleteDialog } from "../src/components/DeleteDialog";
import type { PageActionResult } from "../src/lib/pageActions";

const okDelete: PageActionResult = {
  ok: true,
  path: "Setup-Guide",
  sha: "s",
  commit: "c",
  children: ["Setup-Guide/Linux", "Setup-Guide/Windows"],
};

describe("DeleteDialog", () => {
  it("lists the sub-pages that will be deleted and confirms", async () => {
    const onDelete = vi.fn().mockResolvedValue(okDelete);
    const onDeleted = vi.fn();
    render(
      <DeleteDialog
        title="Setup Guide"
        path="Setup-Guide"
        children={[
          { title: "Linux", path: "Setup-Guide/Linux" },
          { title: "Windows", path: "Setup-Guide/Windows" },
        ]}
        onDelete={onDelete}
        onDeleted={onDeleted}
      />,
    );
    expect(screen.getByText("Linux")).toBeInTheDocument();
    expect(screen.getByText("Windows")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete page" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledWith({ ref: "Setup-Guide" });
    expect(onDeleted).toHaveBeenCalledWith("");
  });

  it("says a leaf page has no sub-pages", () => {
    render(
      <DeleteDialog title="FAQ" path="FAQ" children={[]} onDelete={vi.fn()} onDeleted={vi.fn()} />,
    );
    expect(screen.getByText(/no sub-pages/i)).toBeInTheDocument();
  });

  it("navigates to the parent of a nested page after deletion", async () => {
    const onDeleted = vi.fn();
    render(
      <DeleteDialog
        title="Linux"
        path="Setup-Guide/Linux"
        children={[]}
        onDelete={vi.fn().mockResolvedValue(okDelete)}
        onDeleted={onDeleted}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete page" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(onDeleted).toHaveBeenCalledWith("Setup-Guide");
  });

  it("shows the server reason when the delete is refused", async () => {
    render(
      <DeleteDialog
        title="FAQ"
        path="FAQ"
        children={[]}
        onDelete={vi.fn().mockResolvedValue({
          ok: false,
          status: 403,
          reason: "This action requires the contributor role",
        } satisfies PageActionResult)}
        onDeleted={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete page" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("contributor role");
  });
});
