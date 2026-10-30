import { NextResponse } from "next/server";
import { searchWiki } from "../../../lib/search";
import { getStore } from "../../../lib/store";

export const dynamic = "force-dynamic";

/** GET /api/search?q=... - full-text search (FR-11). Gated by the M11 middleware. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const results = await searchWiki(await getStore(), q);
  return NextResponse.json({ q, results });
}
