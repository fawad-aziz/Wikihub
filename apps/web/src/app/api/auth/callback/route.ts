// M11: OAuth callback. Exchanges the authorization code for tokens, decodes
// the id_token claims, and sets the session cookie.
import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  readState,
  sessionCookieAttributes,
  sessionSecret,
  signSession,
  type SessionUser,
} from "../../../../lib/auth";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function decodeJwtPayload(jwt: string | undefined): Record<string, unknown> {
  if (jwt === undefined) return {};
  const payload = jwt.split(".")[1];
  if (payload === undefined) return {};
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return {};
  }
}

export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const env = process.env;
  const secret = sessionSecret(env);
  if (secret === "") {
    return NextResponse.json({ error: "Sign-in is not configured" }, { status: 503 });
  }
  const state = req.nextUrl.searchParams.get("state");
  const returnTo = state === null ? null : readState(state, secret);
  if (returnTo === null) {
    return NextResponse.json({ error: "Invalid or expired sign-in state" }, { status: 401 });
  }
  const error = req.nextUrl.searchParams.get("error");
  const code = req.nextUrl.searchParams.get("code");
  if (error !== null || code === null) {
    return NextResponse.json(
      { error: `Entra sign-in failed: ${error ?? "missing code"}` },
      { status: 401 },
    );
  }
  const tenant = env.WIKIHUB_ENTRA_TENANT_ID;
  const clientId = env.WIKIHUB_ENTRA_CLIENT_ID;
  if (tenant === undefined || clientId === undefined) {
    return NextResponse.json({ error: "Entra is not configured" }, { status: 503 });
  }
  let token: { id_token?: string } = {};
  try {
    const tokenResponse = await fetch(
      `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code,
          redirect_uri: `${req.nextUrl.origin}/api/auth/callback`,
        }).toString(),
      },
    );
    if (!tokenResponse.ok) throw new Error(`token exchange failed: ${tokenResponse.status}`);
    token = (await tokenResponse.json()) as { id_token?: string };
  } catch {
    return NextResponse.json({ error: "Entra token exchange failed" }, { status: 401 });
  }
  const claims = decodeJwtPayload(token.id_token);
  const user: SessionUser = {
    userId: str(claims.oid) ?? str(claims.preferred_username) ?? "unknown",
    name: str(claims.name) ?? str(claims.preferred_username) ?? "User",
    groups: Array.isArray(claims.groups)
      ? claims.groups.filter((g): g is string => typeof g === "string")
      : [],
  };
  const email = str(claims.email);
  if (email !== undefined) user.email = email;
  const response = NextResponse.redirect(new URL(returnTo, req.nextUrl));
  response.cookies.set(SESSION_COOKIE, signSession(user, secret), sessionCookieAttributes(env));
  return response;
}
