// M14: server-side orchestration for attachment uploads (FR-09).
// Plain functions so they are unit-testable; the thin "use server" wrapper in
// src/actions/attachment.ts resolves the session cookie and calls this.
import { opAttach, readWikiMeta } from "@wikihub/cli";
import type { WikiStore } from "@wikihub/storage";
import { authorOf, guardedActor, mapError, type ActionError } from "./actions";

export interface AttachmentLimits {
  maxBytes: number;
  allowedExtensions: string[];
}

/** Defaults mirror the MIME map of the /attachments serving route. */
export const DEFAULT_ATTACHMENT_LIMITS: AttachmentLimits = {
  maxBytes: 5 * 1024 * 1024,
  allowedExtensions: ["png", "jpg", "jpeg", "gif", "webp", "txt", "md", "pdf", "zip"],
};

/** Parses the `attachments` block of wikihub.config.json; malformed values fall back to defaults. */
export function attachmentLimits(config: Record<string, unknown> | null): AttachmentLimits {
  if (config === null) return DEFAULT_ATTACHMENT_LIMITS;
  const raw = config.attachments;
  if (typeof raw !== "object" || raw === null) return DEFAULT_ATTACHMENT_LIMITS;
  const block = raw as { maxBytes?: unknown; allowedExtensions?: unknown };
  const maxBytes =
    typeof block.maxBytes === "number" && Number.isFinite(block.maxBytes) && block.maxBytes > 0
      ? block.maxBytes
      : DEFAULT_ATTACHMENT_LIMITS.maxBytes;
  let allowedExtensions = DEFAULT_ATTACHMENT_LIMITS.allowedExtensions;
  if (Array.isArray(block.allowedExtensions)) {
    const lowered = block.allowedExtensions
      .filter((ext): ext is string => typeof ext === "string")
      .map((ext) => ext.toLowerCase());
    if (lowered.length > 0) allowedExtensions = lowered;
  }
  return { maxBytes, allowedExtensions };
}

export type AttachmentUploadResult =
  { ok: true; name: string; href: string; sha: string; commit: string | null } | ActionError;

export interface UploadArgs {
  /** File name as chosen by the user (last path segment is used). */
  name: string;
  /** Raw file bytes. */
  data: Uint8Array;
}

/** Uploads an attachment: contributor-only, type allowlist, size limit (FR-09). */
export async function performAttachmentUpload(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: UploadArgs,
): Promise<AttachmentUploadResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  const meta = await readWikiMeta(store);
  const limits = attachmentLimits(meta.config);
  const dot = args.name.lastIndexOf(".");
  const ext = dot === -1 ? "" : args.name.slice(dot + 1).toLowerCase();
  if (ext === "" || !limits.allowedExtensions.includes(ext)) {
    return { ok: false, status: 400, reason: `File type .${ext || "?"} is not allowed` };
  }
  if (args.data.byteLength > limits.maxBytes) {
    return {
      ok: false,
      status: 400,
      reason: `File is ${args.data.byteLength} bytes; the limit is ${limits.maxBytes} bytes`,
    };
  }
  try {
    const result = await opAttach(store, {
      name: args.name,
      data: args.data,
      author: authorOf(gate.actor),
    });
    return { ok: true, ...result };
  } catch (err) {
    return mapError(err);
  }
}
