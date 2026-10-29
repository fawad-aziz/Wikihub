"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performMove, performMovePreview, type MoveArgs } from "../lib/pageActions";

/** Server action: previews a move (how many inbound links change). */
export async function previewMoveAction(args: MoveArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performMovePreview(await getStore(), process.env, cookie, args);
}

/** Server action: renames/moves a page with link rewriting (FR-06). */
export async function movePageAction(args: MoveArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performMove(await getStore(), process.env, cookie, args);
}
