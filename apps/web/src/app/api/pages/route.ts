// M11: the first web write route. The M12 editor builds on it. Every write is
// guarded server-side by requireRole(contributor). CSRF posture relies on the
// SameSite=Strict session cookie plus the application/json requirement; an
// explicit CSRF token lands with M12.
import { NextRequest, NextResponse } from "next/server";
import { opUpdate } from "@wikihub/cli";
import { WikiError } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { getStore } from "../../../lib/store";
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
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const env = process.env;
  const secret = sessionSecret(env);
  const token = sessionTokenFrom(req.headers);
  const user = token === null ? null : readSession(token, secret);
  const store = await getStore();
  const decision = requireRole(getRole(user, await roleTable(store)), "contributor");
  if (!decision.ok) {
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }
  if (user === null) {
    return NextResponse.json({ error: "Sign-in required" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (
    typeof input.ref !== "string" ||
    typeof input.content !== "string" ||
    typeof input.ifSha !== "string"
  ) {
    return NextResponse.json(
      { error: "ref, content and ifSha are required strings" },
      { status: 400 },
    );
  }
  const author = { name: user.name, email: user.email ?? `${user.userId}@wikihub.local` };
  try {
    const result = await opUpdate(store, {
      ref: input.ref,
      content: input.content,
      ifSha: input.ifSha,
      author,
    });
    return NextResponse.json({ path: result.path, sha: result.sha, commit: result.commit });
  } catch (err) {
    if (err instanceof WikiError) {
      if (err.code === "conflict") {
        return NextResponse.json(
          { error: "conflict", currentSha: err.details.currentSha },
          { status: 409 },
        );
      }
      if (err.code === "not_found") {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json({ error: err.code }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
