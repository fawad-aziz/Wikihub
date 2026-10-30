// M11: the first web write route. The M12 editor builds on it. Every write is
// guarded server-side by requireRole(contributor). CSRF posture relies on the
// SameSite=Strict session cookie plus the application/json requirement.
// M22: request IDs, structured logging, counters, and a 503 when the store
// is read-only (GitHub unreachable).
import { NextRequest, NextResponse } from "next/server";
import { opUpdate } from "@wikihub/cli";
import { WikiError } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { getStore } from "../../../lib/store";
import { bumpCounter, logEvent, newRequestId } from "../../../lib/log";
import {
  getRole,
  readSession,
  requireRole,
  sessionSecret,
  sessionTokenFrom,
  type RoleTable,
} from "../../../lib/auth";

export const runtime = "nodejs";

async function roleTable(store: WikiStore): Promise<RoleTable> {
  try {
    const cfg = await store.readFile("wikihub.config.json");
    return (JSON.parse(cfg.content) as { roles?: RoleTable }).roles ?? {};
  } catch {
    return {};
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const requestId = newRequestId();
  const reply = (body: unknown, init?: ResponseInit): NextResponse => {
    const res = NextResponse.json(body, init);
    res.headers.set("x-request-id", requestId);
    return res;
  };
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return reply({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const env = process.env;
  const secret = sessionSecret(env);
  const token = sessionTokenFrom(req.headers);
  const user = token === null ? null : readSession(token, secret);
  const store = await getStore();
  const decision = requireRole(getRole(user, await roleTable(store)), "contributor");
  if (!decision.ok) {
    return reply({ error: decision.reason }, { status: decision.status });
  }
  if (user === null) {
    return reply({ error: "Sign-in required" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (
    typeof input.ref !== "string" ||
    typeof input.content !== "string" ||
    typeof input.ifSha !== "string"
  ) {
    return reply({ error: "ref, content and ifSha are required strings" }, { status: 400 });
  }
  const author = { name: user.name, email: user.email ?? `${user.userId}@wikihub.local` };
  try {
    const result = await opUpdate(store, {
      ref: input.ref,
      content: input.content,
      ifSha: input.ifSha,
      author,
    });
    bumpCounter("saves");
    logEvent("save", { path: result.path }, requestId);
    return reply({ path: result.path, sha: result.sha, commit: result.commit });
  } catch (err) {
    if (err instanceof WikiError) {
      if (err.code === "forbidden" && err.details.reason === "read_only") {
        logEvent("save.rejected", { ref: input.ref, reason: "read_only" }, requestId);
        return reply(
          {
            error: "read_only",
            message: "GitHub is unreachable; saving is disabled until the connection recovers",
          },
          { status: 503 },
        );
      }
      if (err.code === "conflict") {
        bumpCounter("conflicts");
        logEvent("conflict", { ref: input.ref }, requestId);
        return reply({ error: "conflict", currentSha: err.details.currentSha }, { status: 409 });
      }
      if (err.code === "not_found") {
        return reply({ error: "not_found" }, { status: 404 });
      }
      return reply({ error: err.code }, { status: 400 });
    }
    return reply({ error: "Internal error" }, { status: 500 });
  }
}
