// M14: client-side file upload for the editor (FR-09). A plain module (no
// "use server") so it can be imported from client components; it calls the
// server action in actions/attachment.ts.
import { uploadAttachmentAction } from "../actions/attachment";

export type UploadOutcome = { markdown: string } | { error: string };

/** Reads a File as base64 (data URL). */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      resolve(dataUrl.slice(dataUrl.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read the file"));
    reader.readAsDataURL(file);
  });
}

/** Uploads a file and returns the markdown to insert, or the server's error. */
export async function uploadFileAsMarkdown(file: File): Promise<UploadOutcome> {
  try {
    const data = await readAsBase64(file);
    const result = await uploadAttachmentAction({ name: file.name, data });
    if (!result.ok) return { error: result.reason };
    return { markdown: `![${result.name}](${result.href})` };
  } catch {
    return { error: "Upload failed" };
  }
}
