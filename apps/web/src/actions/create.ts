"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import { performCreate, type CreateArgs } from "../lib/actions";

/** Server action: creates a page (FR-04); the session cookie resolves the actor. */
export async function createPageAction(args: CreateArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performCreate(await getStore(), process.env, cookie, args);
}
