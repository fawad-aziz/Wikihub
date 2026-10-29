"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performSave, type SaveArgs } from "../lib/actions";

/** Server action: saves a page with optimistic concurrency (FR-05, FR-13). */
export async function savePageAction(args: SaveArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performSave(await getStore(), process.env, cookie, args);
}
