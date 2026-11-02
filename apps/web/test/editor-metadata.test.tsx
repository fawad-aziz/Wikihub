import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Editor, type SaveArgs } from "../src/components/Editor";
import type { ActionResult } from "../src/lib/actions";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

const okResult: ActionResult = { ok: true, path: "Windows", sha: "new-sha", commit: "c-1" };

const body = "# Windows\n\nInstall steps.\n\n- one\n- two";

function renderEditor(initialContent: string) {
  const onSave = vi.fn().mockResolvedValue(okResult);
  render(
    <Editor
      path="Windows"
      title="Windows"
      initialContent={initialContent}
      sha="base-sha"
      onSave={onSave}
      onSaved={vi.fn()}
    />,
  );
  return { onSave };
}

describe("Editor metadata form (M24)", () => {
  it("shows the parsed front matter values in the form", () => {
    renderEditor(`---\ntitle: Windows\nowner: platform\n---\n\n${body}`);
    expect((screen.getByLabelText("Owner") as HTMLInputElement).value).toBe("platform");
    expect((screen.getByLabelText("Component") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Depends on") as HTMLInputElement).value).toBe("");
  });

  it("saving through the form leaves the body byte-identical (done-when)", async () => {
    const { onSave } = renderEditor(`---\nowner: platform\n---\n\n${body}`);
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "me" } });
    fireEvent.change(screen.getByLabelText("Component"), { target: { value: "installer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const args = onSave.mock.calls[0]![0] as SaveArgs;
    expect(args.content).toBe(`---\nowner: me\ncomponent: installer\n---\n\n${body}`);
  });

  it("adds front matter to a page that has none, body untouched", async () => {
    const plain = "# Windows\n\nInstall steps.";
    const { onSave } = renderEditor(plain);
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "me" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const args = onSave.mock.calls[0]![0] as SaveArgs;
    expect(args.content).toBe(`---\nowner: me\n---\n${plain}`);
  });

  it("clearing a field removes it from the front matter", async () => {
    const { onSave } = renderEditor(`---\nowner: me\ntitle: Windows\n---\n\n${body}`);
    fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const args = onSave.mock.calls[0]![0] as SaveArgs;
    expect(args.content).toBe(`---\ntitle: Windows\n---\n\n${body}`);
  });

  it("a page without front matter still saves unchanged when the form is unused", async () => {
    const plain = "# Windows\n\nInstall steps.";
    const { onSave } = renderEditor(plain);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const args = onSave.mock.calls[0]![0] as SaveArgs;
    expect(args.content).toBe(plain);
  });
});
