import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Editor, type SaveArgs } from "../src/components/Editor";
import type { ActionResult } from "../src/lib/actions";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

const okResult: ActionResult = {
  ok: true,
  path: "Setup-Guide/Windows",
  sha: "new-sha",
  commit: "c-1",
};

function renderEditor(
  overrides: {
    onSave?: (args: SaveArgs) => Promise<ActionResult>;
    onSaved?: (path: string) => void;
    initialContent?: string;
    sha?: string;
  } = {},
) {
  const onSave = overrides.onSave ?? vi.fn().mockResolvedValue(okResult);
  const utils = render(
    <Editor
      path="Setup-Guide/Windows"
      title="Windows"
      initialContent={overrides.initialContent ?? "# Windows\n\nInstall steps."}
      sha={overrides.sha ?? "base-sha"}
      onSave={onSave}
      onSaved={overrides.onSaved}
    />,
  );
  return { ...utils, onSave };
}

describe("Editor", () => {
  it("shows the initial content and a live preview", () => {
    renderEditor();
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    expect(textarea.value).toBe("# Windows\n\nInstall steps.");
    expect(screen.getByRole("heading", { name: "Windows" })).toBeInTheDocument();
  });

  it("updates the preview while typing", async () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText("Markdown source"), {
      target: { value: "# Renamed\n\ntext" },
    });
    expect(await screen.findByRole("heading", { name: "Renamed" })).toBeInTheDocument();
  });

  it("saves the edited content with the base sha and reports the new path", async () => {
    const onSaved = vi.fn();
    const { onSave } = renderEditor({ onSaved });
    fireEvent.change(screen.getByLabelText("Markdown source"), {
      target: { value: "# Windows\n\nEdited." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      ref: "Setup-Guide/Windows",
      content: "# Windows\n\nEdited.",
      ifSha: "base-sha",
    });
    expect(onSaved).toHaveBeenCalledWith("Setup-Guide/Windows");
  });

  it("on conflict, shows the newer version beside the draft and loses nothing", async () => {
    const onSave = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      currentSha: "new-sha",
      currentContent: "# Windows\n\nFrom another session.",
    } satisfies ActionResult);
    renderEditor({ onSave, initialContent: "# Windows\n\nMy draft." });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/newer version/i)).toBeInTheDocument();
    expect(screen.getByText("From another session.")).toBeInTheDocument();
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    expect(textarea.value).toBe("# Windows\n\nMy draft.");

    fireEvent.click(screen.getByRole("button", { name: "Overwrite with my version" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave).toHaveBeenLastCalledWith({
      ref: "Setup-Guide/Windows",
      content: "# Windows\n\nMy draft.",
      ifSha: "new-sha",
    });
  });

  it("can load the newer version into the editor", async () => {
    const onSave = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      currentSha: "new-sha",
      currentContent: "# Windows\n\nNewer text.",
    } satisfies ActionResult);
    renderEditor({ onSave, initialContent: "# Windows\n\nOld draft." });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/newer version/i);
    fireEvent.click(screen.getByRole("button", { name: "Use newer version" }));
    const textarea = screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
    expect(textarea.value).toBe("# Windows\n\nNewer text.");
  });

  it("shows the server reason for a refused save", async () => {
    const onSave = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      reason: "This action requires the contributor role",
    } satisfies ActionResult);
    renderEditor({ onSave });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("requires the contributor role");
  });
});
