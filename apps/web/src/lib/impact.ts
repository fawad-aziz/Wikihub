// M29: impact check for the editor (IA-06). The shared CLI pipeline runs on
// the draft; the in-memory index is cached per HEAD SHA and dropped by the
// M22 webhook on every push.
import * as path from "node:path";
import { buildIndex, createSqliteIndex, type ImpactIndex } from "@wikihub/impact";
import type { WikiStore } from "@wikihub/storage";
import {
  impactMode,
  makeImpactProviders,
  opImpact,
  recordFeedback,
  readWikiMeta,
  type ImpactItem,
  type ImpactMode,
} from "@wikihub/cli";
import { mapError, resolveActor, type ActionError } from "./actions";
import { pageHref } from "./page";

/** One wiki = one store, so the index repo key can be a constant. */
const REPO = "wiki";

let index: ImpactIndex | null = null;
let indexHead: string | null = null;

/** Drops the cached impact index (called by the webhook on push, M22/M29). */
export function clearImpactState(): void {
  index = null;
  indexHead = null;
}

/** One shared in-memory impact index, rebuilt only when HEAD moves. */
export async function getImpactIndex(store: WikiStore): Promise<ImpactIndex> {
  const head = await store.head();
  if (index === null || indexHead !== head) {
    const fresh = createSqliteIndex(":memory:");
    await buildIndex(fresh, store, REPO);
    index = fresh;
    indexHead = head;
  }
  return index;
}

/** Where shadow-mode reports and feedback land for this deployment. */
export function impactDataDir(env: NodeJS.ProcessEnv): string {
  return (
    env.WIKIHUB_IMPACT_DATA ?? path.resolve(process.cwd(), "..", "..", ".wikihub-dev", "impact")
  );
}

/** The wiki's impact mode from wikihub.config.json (off/shadow/on). */
export async function performImpactMode(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
): Promise<ImpactMode> {
  const meta = await readWikiMeta(store);
  return impactMode(meta.config, env.NODE_ENV === "production");
}

export interface ImpactCheckArgs {
  /** Page path, title, or pageId. */
  ref: string;
  /** The draft markdown currently in the editor. */
  content: string;
}

/** A report item with its clickable href (the .md suffix is stripped). */
export type ImpactItemView = ImpactItem & { href: string };

export type ImpactCheckResult =
  | {
      ok: true;
      mode: ImpactMode;
      trivial: boolean;
      items: ImpactItemView[];
      errors: { page: string; error: string }[];
      modelCalls: number;
    }
  | ActionError;

/**
 * Runs the shared pipeline on the editor draft (before = HEAD content,
 * after = draft). Any signed-in actor may run it; anonymous gets 401.
 */
export async function performImpactCheck(
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  store: WikiStore,
  args: ImpactCheckArgs,
): Promise<ImpactCheckResult> {
  const actor = await resolveActor(env, cookieHeader, store);
  if (actor === null) return { ok: false, status: 401, reason: "Sign-in required" };
  try {
    const { report } = await opImpact(store, {
      path: args.ref,
      draft: args.content,
      index: await getImpactIndex(store),
      providers: makeImpactProviders(env),
      dataDir: impactDataDir(env),
      repo: REPO,
      env,
    });
    return {
      ok: true,
      mode: report.mode,
      trivial: report.trivial,
      items: report.items.map((item) => ({
        ...item,
        href: pageHref(item.page.replace(/\.md$/, "")),
      })),
      errors: report.errors,
      modelCalls: report.modelCalls,
    };
  } catch (err) {
    return mapError(err);
  }
}

export interface ImpactFeedbackArgs {
  ref: string;
  candidate: string;
  quote: string;
  useful: boolean;
}

/** Records one Useful / Not-useful click from the panel (IA-09). */
export async function performImpactFeedback(
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  store: WikiStore,
  args: ImpactFeedbackArgs,
): Promise<{ ok: true } | ActionError> {
  const actor = await resolveActor(env, cookieHeader, store);
  if (actor === null) return { ok: false, status: 401, reason: "Sign-in required" };
  try {
    recordFeedback(impactDataDir(env), { ...args });
    return { ok: true };
  } catch {
    return { ok: false, status: 500, reason: "Internal error" };
  }
}
