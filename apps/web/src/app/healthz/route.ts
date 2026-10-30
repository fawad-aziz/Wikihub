import { NextResponse } from "next/server";

/** Liveness/readiness probe for the container host and the deploy smoke test. */
export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ status: "ok" });
}
