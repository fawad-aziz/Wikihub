// M14: uploads an attachment into .attachments/ in one commit (FR-09).
import { forbidden } from "@wikihub/core";
import type { Author, WikiStore } from "@wikihub/storage";
import { baseOf, readWikiMeta } from "./common.js";

export interface AttachOptions {
  /** File name (path separators are ignored; only the last segment is used). */
  name: string;
  /** Raw file bytes. */
  data: Uint8Array;
  /** Commit message; defaults to "Add attachment <final name>". */
  message?: string;
  author: Author;
}

export interface AttachResult {
  /** The stored file name (collision-safe). */
  name: string;
  /** Markdown-referenceable wiki URL for the attachment. */
  href: string;
  /** New HEAD SHA. */
  sha: string;
  /** Commit SHA, or null when the change was a no-op. */
  commit: string | null;
}

/** Chooses `name` or the first free `stem-N.ext` variant. */
function collisionSafeName(name: string, existing: ReadonlySet<string>): string {
  if (!existing.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; ; i += 1) {
    const candidate = `${stem}-${i}${ext}`;
    if (!existing.has(candidate)) return candidate;
  }
}

/** Stores a file under .attachments/ with a collision-safe name, in one commit. */
export async function opAttach(store: WikiStore, opts: AttachOptions): Promise<AttachResult> {
  const name = baseOf(opts.name);
  if (name === "") throw forbidden("Attachment name must not be empty", { reason: "empty_name" });
  const meta = await readWikiMeta(store);
  const existing = new Set(meta.attachments.map((attachment) => baseOf(attachment)));
  const finalName = collisionSafeName(name, existing);
  const baseSha = await store.head();
  const result = await store.writeFiles({
    baseSha,
    writes: {},
    binaryWrites: { [`.attachments/${finalName}`]: opts.data },
    deletes: [],
    message: opts.message ?? `Add attachment ${finalName}`,
    author: opts.author,
  });
  return {
    name: finalName,
    href: `/.attachments/${finalName}`,
    sha: result.sha,
    commit: result.commit,
  };
}
