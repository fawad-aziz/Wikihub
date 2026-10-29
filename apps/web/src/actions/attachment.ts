"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performAttachmentUpload } from "../lib/attachments";

/** Server action: uploads a file into .attachments/ (FR-09). `data` is base64. */
export async function uploadAttachmentAction(args: { name: string; data: string }) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  const bytes = Uint8Array.from(atob(args.data), (char) => char.charCodeAt(0));
  return performAttachmentUpload(await getStore(), process.env, cookie, {
    name: args.name,
    data: bytes,
  });
}
