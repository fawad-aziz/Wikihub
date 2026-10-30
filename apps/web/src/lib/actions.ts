// M12: server-side orchestration for the create/edit UI (FR-04, FR-05, FR-13).
// Plain functions so they are unit-testable; the thin "use server" wrappers in
// src/actions/* resolve the session cookie and call these.
import { opCreate, opUpdate } from "@wikihub/cli";
import { WikiError } from "@wikihub/core";
import type { Author, WikiStore } from "@wikihub/storage";
import {
  devBypassRole,
  getRole,
  readSession,
  requireRole,
  sessionSecret,
  sessionTokenFrom,
  type Role,
  type RoleTable,
  type SessionUser,
} from "./auth";
import { bumpCounter, logEvent } from "./log";

/** A signed-in actor with a resolved role: the session user or the dev-bypass user. */
export interface Actor {
  role: Role;
  user: SessionUser;
}

/** The error shape shared by the write actions (reason-based, no conflict body). */
export type ActionError = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 500 | 503;
  reason: string;
};

/** The result of a write action, in a shape the client screens can render. */
export type ActionResult =
  | { ok: true; path: string; sha: string; commit: string | null }
  | { ok: false; status: 409; currentSha: string; currentContent: string }
  | ActionError;

/** Role table from wikihub.config.json ({} when absent or unparsable). */
export async function roleTable(store: WikiStore): Promise<RoleTable> {
  try {
    const cfg = await store.readFile("wikihub.config.json");
    const parsed = JSON.parse(cfg.content) as { roles?: RoleTable };
    return parsed.roles ?? {};
  } catch {
    return {};
  }
}

/** Resolves the actor for a request: a valid session cookie, else the dev bypass. */
export async function resolveActor(
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  store: WikiStore,
): Promise<Actor | null> {
  const secret = sessionSecret(env);
  if (cookieHeader !== null && secret !== "") {
    const token = sessionTokenFrom({ cookie: cookieHeader });
    if (token !== null) {
      const user = readSession(token, secret);
      if (user !== null) {
        const role = getRole(user, await roleTable(store));
        if (role !== null) return { role, user };
      }
    }
  }
  const devRole = devBypassRole(env);
  if (devRole !== null) {
    const group = (await roleTable(store))[devRole];
    if (group !== undefined) {
      return {
        role: devRole,
        user: { userId: `dev-${devRole}`, name: `Dev ${devRole}`, groups: [group] },
      };
    }
  }
  return null;
}

export function authorOf(actor: Actor): Author {
  return {
    name: actor.user.name,
    email: actor.user.email ?? `${actor.user.userId}@wikihub.local`,
  };
}

/** Every write action requires the contributor role (FR-10). */
export async function guardedActor(
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  store: WikiStore,
): Promise<{ actor: Actor } | { error: ActionError }> {
  const actor = await resolveActor(env, cookieHeader, store);
  if (actor === null) return { error: { ok: false, status: 401, reason: "Sign-in required" } };
  const decision = requireRole(actor.role, "contributor");
  if (!decision.ok) return { error: decision };
  return { actor };
}

export function mapError(err: unknown): ActionError {
  if (err instanceof WikiError) {
    if (err.code === "forbidden" && err.details.reason === "read_only") {
      return {
        ok: false,
        status: 503,
        reason: "GitHub is unreachable; saving is disabled until the connection recovers",
      };
    }
    if (err.code === "invalid_title") {
      const reason = typeof err.details.reason === "string" ? err.details.reason : "unknown";
      return { ok: false, status: 400, reason: `Invalid title: ${reason}` };
    }
    if (err.code === "not_found") return { ok: false, status: 404, reason: "Page not found" };
    if (err.code === "conflict") {
      const reason = err.details.reason;
      return {
        ok: false,
        status: 400,
        reason:
          reason === "already_exists"
            ? "A page with this title already exists under the chosen parent"
            : "The page changed since you loaded it",
      };
    }
    return { ok: false, status: 400, reason: err.code };
  }
  return { ok: false, status: 500, reason: "Internal error" };
}

export interface CreateArgs {
  /** Parent page path or title; "" for the wiki root. */
  parent: string;
  title: string;
  content: string;
}

/** Creates a page and its .order entry in one commit (FR-04). */
export async function performCreate(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: CreateArgs,
): Promise<ActionResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const result = await opCreate(store, {
      parent: args.parent,
      title: args.title,
      content: args.content,
      author: authorOf(gate.actor),
    });
    return { ok: true, path: result.path, sha: result.sha, commit: result.commit };
  } catch (err) {
    return mapError(err);
  }
}

export interface SaveArgs {
  /** Page path, title, or pageId. */
  ref: string;
  content: string;
  /** Blob SHA the draft was based on; a mismatch raises the conflict screen. */
  ifSha: string;
}

/** Replaces a page body in one commit (FR-05); a stale ifSha returns the newer
 *  content so the editor can show the conflict screen (FR-13). */
export async function performSave(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: SaveArgs,
): Promise<ActionResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const result = await opUpdate(store, {
      ref: args.ref,
      content: args.content,
      ifSha: args.ifSha,
      author: authorOf(gate.actor),
    });
    bumpCounter("saves");
    logEvent("save", { path: result.path });
    return { ok: true, path: result.path, sha: result.sha, commit: result.commit };
  } catch (err) {
    if (err instanceof WikiError && err.code === "conflict") {
      bumpCounter("conflicts");
      logEvent("conflict", { ref: args.ref });
      const currentSha = err.details.currentSha;
      const currentPath = err.details.path;
      if (typeof currentSha === "string" && typeof currentPath === "string") {
        try {
          const file = await store.readFile(`${currentPath}.md`);
          return { ok: false, status: 409, currentSha, currentContent: file.content };
        } catch {
          // The file vanished between the conflict and the re-read; fall through.
        }
      }
      return { ok: false, status: 400, reason: "The page changed since you loaded it" };
    }
    return mapError(err);
  }
}
