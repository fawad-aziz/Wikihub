// M22: GitHub push webhook (NF-08). A verified push clears the store's
// per-SHA caches, the search index, and the wiki snapshot so new content
// is visible without a restart. Signature verification follows GitHub's x-hub-signature-256
// scheme: the sha256 HMAC of the raw request body with the shared secret.
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getStore } from "../../../../lib/store";
import { logEvent, newRequestId } from "../../../../lib/log";
import { clearSearchIndex } from "../../../../lib/search";
import { clearSnapshot } from "../../../../lib/snapshot";
import { clearImpactState } from "../../../../lib/impact";
import { GitHubStore, type WikiStore } from "@wikihub/storage";
import { ResilientStore } from "../../../../lib/resilient";
import { runPrImpact, type PrEvent } from "../../../../lib/prImpact";
import {
  codeRepoFor,
  makeCodeStore,
  runCodePrImpact,
  type CodeImpactResult,
} from "../../../../lib/codeImpact";

export const runtime = "nodejs";

function signatureMatches(rawBody: string, provided: string | null, secret: string): boolean {
  if (provided === null || !provided.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const candidate = Buffer.from(provided.slice("sha256=".length));
  const answer = Buffer.from(expected);
  if (candidate.length !== answer.length) return false;
  return timingSafeEqual(candidate, answer);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const requestId = newRequestId();
  const secret = process.env.WIKIHUB_WEBHOOK_SECRET ?? "";
  if (secret === "") {
    logEvent("webhook.rejected", { reason: "not_configured" }, requestId);
    return NextResponse.json({ error: "Webhook secret is not configured" }, { status: 503 });
  }
  const body = await req.text();
  if (!signatureMatches(body, req.headers.get("x-hub-signature-256"), secret)) {
    logEvent("webhook.rejected", { reason: "bad_signature" }, requestId);
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  const event = req.headers.get("x-github-event") ?? "";
  if (event === "pull_request") return handlePullRequest(body, requestId);
  if (event !== "push") {
    logEvent("webhook.ignored", { event }, requestId);
    return NextResponse.json({ ok: true, ignored: event !== "ping" });
  }
  const store = await getStore();
  store.clearCaches?.();
  clearSearchIndex();
  clearSnapshot();
  clearImpactState();
  logEvent("webhook.push", { delivery: req.headers.get("x-github-delivery") }, requestId);
  return NextResponse.json({ ok: true });
}

/** Unwraps to the GitHubStore when the deployment is GitHub-backed (M30). */
function githubStoreOf(store: WikiStore): GitHubStore | null {
  const inner = store instanceof ResilientStore ? store.innerStore : store;
  return inner instanceof GitHubStore ? inner : null;
}

/** The repository full_name carried by the event, when present (M32). */
function repositoryFullName(event: Record<string, unknown>): string {
  const repository = event["repository"];
  if (typeof repository !== "object" || repository === null) return "";
  const fullName = (repository as Record<string, unknown>)["full_name"];
  return typeof fullName === "string" ? fullName : "";
}

/** Reads wikihub.config.json from the wiki; null when missing or invalid (M32). */
async function wikiConfigOf(github: GitHubStore): Promise<Record<string, unknown> | null> {
  try {
    const { content } = await github.readFile("wikihub.config.json");
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** pull_request events run the impact pipeline and post one comment (M30). */
async function handlePullRequest(body: string, requestId: string): Promise<NextResponse> {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    logEvent("webhook.pull_request", { error: "bad_json" }, requestId);
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const event = (payload ?? {}) as Record<string, unknown>;
  const action = typeof event["action"] === "string" ? event["action"] : "";
  if (!["opened", "synchronize", "reopened"].includes(action)) {
    logEvent("webhook.ignored", { event: "pull_request", action }, requestId);
    return NextResponse.json({ ok: true, ignored: true });
  }
  const info = (event["pull_request"] ?? {}) as Record<string, unknown>;
  const base = (info["base"] ?? {}) as Record<string, unknown>;
  const head = (info["head"] ?? {}) as Record<string, unknown>;
  const pr: PrEvent = {
    number: Number(info["number"] ?? 0),
    draft: info["draft"] === true,
    baseSha: String(base["sha"] ?? ""),
    headSha: String(head["sha"] ?? ""),
  };
  const store = await getStore();
  const github = githubStoreOf(store);
  if (github === null) {
    logEvent("webhook.ignored", { event: "pull_request", reason: "not_github_store" }, requestId);
    return NextResponse.json({ ok: true, ignored: true });
  }
  const codeRepo = codeRepoFor(await wikiConfigOf(github), repositoryFullName(event));
  if (codeRepo !== null) {
    let codeResult: CodeImpactResult;
    try {
      codeResult = await runCodePrImpact({
        codeStore: makeCodeStore(codeRepo),
        wikiStore: github,
        pr,
        codeRepo,
      });
    } catch (err) {
      logEvent("webhook.code_pull_request", { number: pr.number, error: String(err) }, requestId);
      return NextResponse.json(
        { ok: false, error: "Code impact analysis failed" },
        { status: 502 },
      );
    }
    logEvent(
      "webhook.code_pull_request",
      { action, number: pr.number, repo: codeRepo.repo, ...codeResult },
      requestId,
    );
    return NextResponse.json({ ok: true, codeImpact: codeResult });
  }
  let result;
  try {
    result = await runPrImpact({ store: github, pr });
  } catch (err) {
    logEvent("webhook.pull_request", { number: pr.number, error: String(err) }, requestId);
    return NextResponse.json({ ok: false, error: "Impact analysis failed" }, { status: 502 });
  }
  logEvent("webhook.pull_request", { action, number: pr.number, ...result }, requestId);
  return NextResponse.json({ ok: true, impact: result });
}
