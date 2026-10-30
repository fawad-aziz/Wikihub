// M19: FR-23 - old ADO ?pageId= and _wiki URLs land on the right page.
// GET /r reads redirects.json from the wiki store and 302-redirects to the
// new page; unknown ids get 404, missing ids get 400.
import { NextRequest, NextResponse } from "next/server";
import { getStore } from "../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Normalizes a redirects.json value to a wiki path (no /wiki/, no .md). */
function wikiPathOf(value: string): string {
  let out = value.trim().split("#")[0]!.trim();
  while (out.startsWith("/")) out = out.slice(1);
  if (out.startsWith("wiki/")) out = out.slice("wiki/".length);
  if (out.endsWith(".md")) out = out.slice(0, -3);
  return out;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const params = req.nextUrl.searchParams;
  const pageId = params.get("pageId");
  const url = params.get("url");
  const fromUrl = url !== null ? url.match(/[?&]pageId=(\d+)/)?.[1] : undefined;
  const id = pageId ?? fromUrl ?? null;
  if (id === null || id === "") {
    return NextResponse.json(
      { error: "pageId is required (or pass the old url with ?pageId=)" },
      { status: 400 },
    );
  }
  let redirects: Record<string, string> = {};
  try {
    const store = await getStore();
    const { content } = await store.readFile("redirects.json");
    redirects = JSON.parse(content) as Record<string, string>;
  } catch {
    redirects = {};
  }
  const target = redirects[id];
  if (target === undefined) {
    return NextResponse.json({ error: `unknown pageId ${id}` }, { status: 404 });
  }
  return NextResponse.redirect(new URL(`/wiki/${wikiPathOf(target)}`, req.url), 302);
}
