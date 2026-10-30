// M11: edge middleware gate. Runs on the edge runtime, so it only checks the
// presence of the session cookie (node:crypto is unavailable there) plus the
// dev-bypass role. Tokens are validated in the server routes.
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, authGate, devBypassRole, signinUrl } from "./lib/auth-edge";

export function middleware(req: NextRequest): NextResponse {
  const hasSession = req.cookies.get(SESSION_COOKIE) !== undefined;
  if (authGate(req.nextUrl, hasSession, devBypassRole(process.env)) === "signin") {
    const target = signinUrl(req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(new URL(target, req.nextUrl));
  }
  return NextResponse.next();
}

export const config = {
  // /healthz is excluded so the container liveness probe (and the deploy
  // smoke) reach it without a session.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|healthz).*)"],
};
