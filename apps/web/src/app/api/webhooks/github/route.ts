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
  if (event !== "push") {
    logEvent("webhook.ignored", { event }, requestId);
    return NextResponse.json({ ok: true, ignored: event !== "ping" });
  }
  const store = await getStore();
  store.clearCaches?.();
  clearSearchIndex();
  clearSnapshot();
  logEvent("webhook.push", { delivery: req.headers.get("x-github-delivery") }, requestId);
  return NextResponse.json({ ok: true });
}
