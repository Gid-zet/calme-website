import { NextResponse, type NextRequest } from "next/server";
import { googleAuthUrl, googleConfigured, randomString } from "@/lib/server/google";
import { appUrl } from "@/lib/server/request";
import { isValidTimeZone } from "@/lib/scheduling/time";

// Route files may only export handlers and route config, so the cookie name is a plain const.
const OAUTH_STATE_COOKIE = "calme_oauth";

/**
 * GET /api/auth/google?role=client|psychologist&next=/path&tz=Africa/Accra
 * Starts Google sign-in. The state, PKCE verifier and nonce live in a 10-minute httpOnly cookie scoped to this route.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!googleConfigured()) return NextResponse.redirect(new URL("/sign-in?error=google_unavailable", req.url));

  const role = p.get("role") === "psychologist" ? "psychologist" : "client";
  const next = (p.get("next") ?? "").slice(0, 300);
  const tzParam = p.get("tz") ?? "";
  const tz = tzParam && tzParam.length <= 64 && isValidTimeZone(tzParam) ? tzParam : "Africa/Accra";
  const state = randomString();
  const verifier = randomString();
  const nonce = randomString();
  const redirectUri = `${await appUrl()}/api/auth/google/callback`;

  const res = NextResponse.redirect(googleAuthUrl({ state, verifier, nonce, redirectUri }));
  res.cookies.set(OAUTH_STATE_COOKIE, Buffer.from(JSON.stringify({ state, verifier, nonce, role, next, tz })).toString("base64url"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // must survive the top-level redirect back from Google
    path: "/api/auth/google",
    maxAge: 600,
  });
  return res;
}
