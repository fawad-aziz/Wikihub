"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performReorder, type ReorderArgs } from "../lib/pageActions";

/** Server action: rewrites one .order file from a drag-and-drop reorder (FR-08). */
export async function reorderAction(args: ReorderArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performReorder(await getStore(), process.env, cookie, args);
}
