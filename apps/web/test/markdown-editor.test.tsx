// M14: paste and drop image upload in the markdown editor (FR-09).
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "../src/components/MarkdownEditor";

type UploadOutcome = { markdown: string } | { error: string };

function imageFile(name = "shot.png"): File {
  return new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], name, {
    type: "image/png",
  });
}

function pasteEvent(file: File) {
  return {
    clipboardData: {
      items: [{ kind: "file", getAsFile: () => file }],
      files: [file],
    },
  };
}

function Harness({
  onUploadFile,
  initial = "Hello",
}: {
  onUploadFile: (file: File) => Promise<UploadOutcome>;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  return <MarkdownEditor value={value} onChange={setValue} onUploadFile={onUploadFile} />;
}

describe("MarkdownEditor uploads", () => {
  it("inserts the returned markdown at the caret when an image is pasted", async () => {
    const onUploadFile = vi.fn().mockResolvedValue({
      markdown: "![shot.png](/.attachments/shot.png)",
    });
    const { container } = render(<Harness onUploadFile={onUploadFile} />);
    fireEvent.paste(screen.getByLabelText("Markdown source"), pasteEvent(imageFile()));
    await vi.waitFor(() => expect(onUploadFile).toHaveBeenCalledTimes(1));
    expect(onUploadFile).toHaveBeenCalledWith(expect.any(File));
    await vi.waitFor(() =>
      expect(screen.getByLabelText("Markdown source")).toHaveValue(
        "![shot.png](/.attachments/shot.png)Hello",
      ),
    );
    await vi.waitFor(() => {
      const img = container.querySelector(".wikihub-editor-preview img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("/.attachments/shot.png");
    });
  });

  it("shows the server error and keeps the draft when the upload is refused", async () => {
    const onUploadFile = vi.fn().mockResolvedValue({
      error: "File type .exe is not allowed",
    });
    const exe = new File([new Uint8Array([1, 2, 3])], "a.exe", {
      type: "application/x-msdownload",
    });
    render(<Harness initial="Draft" onUploadFile={onUploadFile} />);
    fireEvent.paste(screen.getByLabelText("Markdown source"), pasteEvent(exe));
    await vi.waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("File type .exe is not allowed"),
    );
    expect(onUploadFile).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Markdown source")).toHaveValue("Draft");
  });

  it("uploads a dropped file", async () => {
    const onUploadFile = vi.fn().mockResolvedValue({
      markdown: "![d.png](/.attachments/d.png)",
    });
    const onChange = vi.fn();
    const { container } = render(
      <MarkdownEditor value="" onChange={onChange} onUploadFile={onUploadFile} />,
    );
    const grid = container.querySelector(".wikihub-editor-grid");
    expect(grid).not.toBeNull();
    fireEvent.drop(grid!, { dataTransfer: { files: [imageFile("d.png")] } });
    await vi.waitFor(() => expect(onUploadFile).toHaveBeenCalledTimes(1));
    expect(onUploadFile).toHaveBeenCalledWith(expect.any(File));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith("![d.png](/.attachments/d.png)"));
  });
});
