"use server";

import { cookies } from "next/headers";
import { getStore } from "../lib/store";
import { SESSION_COOKIE } from "../lib/auth";
import {
  performImpactCheck,
  performImpactFeedback,
  performImpactMode,
  type ImpactCheckArgs,
  type ImpactItemView,
} from "../lib/impact";

/** Server action: runs the impact pipeline on the editor draft (M29). */
export async function checkImpactAction(args: ImpactCheckArgs) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performImpactCheck(process.env, cookie, await getStore(), args);
}

/** Server action: records one panel feedback click (Useful / Not useful). */
export async function rateImpactAction(item: ImpactItemView, useful: boolean) {
  const cookie = cookies().get(SESSION_COOKIE)?.value ?? null;
  return performImpactFeedback(process.env, cookie, await getStore(), {
    ref: item.page,
    candidate: item.page,
    quote: item.quote,
    useful,
  });
}

/** Server action: the wiki's current impact mode (off/shadow/on). */
export async function impactModeAction() {
  return { mode: await performImpactMode(await getStore(), process.env) };
}
