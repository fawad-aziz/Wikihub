"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performDelete, type DeleteArgs } from "../lib/pageActions";

/** Server action: deletes a page and its sub-pages (FR-07). */
export async function deletePageAction(args: DeleteArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performDelete(await getStore(), process.env, cookie, args);
}
