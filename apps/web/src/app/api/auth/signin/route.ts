// M11: sign-in entry point. Redirects to the Entra authorize URL, or
// (development only, refused in production) sets a session via the dev-bypass
// role when Entra is not configured.
import { NextRequest, NextResponse } from "next/server";
import { getStore } from "../../../../lib/store";
import {
  SESSION_COOKIE,
  devBypassRole,
  readSession,
  sessionCookieAttributes,
  sessionSecret,
  signSession,
  signState,
  type RoleTable,
} from "../../../../lib/auth";

export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const env = process.env;
  const rawCallback = req.nextUrl.searchParams.get("callbackUrl");
  const callbackUrl =
    rawCallback !== null && rawCallback.startsWith("/") && !rawCallback.startsWith("//")
      ? rawCallback
      : "/";
  const secret = sessionSecret(env);
  if (secret === "") {
    return NextResponse.json(
      { error: "Sign-in is not configured. Set WIKIHUB_SESSION_SECRET." },
      { status: 503 },
    );
  }
  const existing = req.cookies.get(SESSION_COOKIE);
  if (existing && readSession(existing.value, secret)) {
    return NextResponse.redirect(new URL(callbackUrl, req.nextUrl));
  }
  const tenant = env.WIKIHUB_ENTRA_TENANT_ID;
  const clientId = env.WIKIHUB_ENTRA_CLIENT_ID;
  if (tenant !== undefined && clientId !== undefined) {
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: `${req.nextUrl.origin}/api/auth/callback`,
      scope: "openid profile email",
      response_mode: "query",
      state: signState(callbackUrl, secret),
    });
    const authorizeUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${params.toString()}`;
    return NextResponse.redirect(new URL(authorizeUrl));
  }
  const devRole = devBypassRole(env);
  if (devRole !== null) {
    const store = await getStore();
    let table: RoleTable = {};
    try {
      const cfg = await store.readFile("wikihub.config.json");
      table = (JSON.parse(cfg.content) as { roles?: RoleTable }).roles ?? {};
    } catch {
      table = {};
    }
    const group = table[devRole];
    if (group === undefined) {
      return NextResponse.json(
        { error: `No Entra group is configured for role "${devRole}" in wikihub.config.json.` },
        { status: 400 },
      );
    }
    const response = NextResponse.redirect(new URL(callbackUrl, req.nextUrl));
    response.cookies.set(
      SESSION_COOKIE,
      signSession({ userId: `dev-${devRole}`, name: `Dev ${devRole}`, groups: [group] }, secret),
      sessionCookieAttributes(env),
    );
    return response;
  }
  return NextResponse.json(
    {
      error:
        "Sign-in is not configured. Set WIKIHUB_ENTRA_TENANT_ID and WIKIHUB_ENTRA_CLIENT_ID, or WIKIHUB_DEV_ROLE in development.",
    },
    { status: 503 },
  );
}
