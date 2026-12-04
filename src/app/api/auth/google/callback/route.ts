import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { logActivity } from "@/lib/server/audit";
import { HOME_FOR_ROLE, safeNext } from "@/lib/server/auth";
import {
  exchangeCode,
  GOOGLE_PENDING_COOKIE,
  GoogleAuthError,
  googleConfigured,
  PENDING_MAX_AGE_SECONDS,
  safeEqual,
  signPending,
} from "@/lib/server/google";
import { resolveGoogleIdentity } from "@/lib/server/oauth-accounts";
import { rateLimit } from "@/lib/server/rate-limit";
import { appUrl } from "@/lib/server/request";
import { createSession } from "@/lib/server/session";

const STATE_COOKIE = "calme_oauth";

/** GET /api/auth/google/callback — Google sends the person back here with ?code&state (or ?error). */
export async function GET(req: NextRequest) {
  const fail = (code: string, path = "/sign-in") => {
    const res = NextResponse.redirect(new URL(`${path}?error=${code}`, req.url));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth/google" });
    return res;
  };
  if (!googleConfigured()) return fail("google_unavailable");

  const p = req.nextUrl.searchParams;
  const raw = req.cookies.get(STATE_COOKIE)?.value;
  let saved: { state: string; verifier: string; nonce: string; role: "client" | "psychologist"; next: string; tz: string } | null = null;
  try {
    saved = raw ? JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) : null;
  } catch {
    saved = null;
  }
  const back = saved?.role === "psychologist" ? "/sign-up" : "/sign-in";
  if (p.get("error")) return fail("google_cancelled", back);
  const code = p.get("code");
  const state = p.get("state");
  if (!saved || !code || !state || !safeEqual(state, saved.state)) return fail("google_expired", back);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!(await rateLimit(`google:ip:${ip}`, 20, 600)).ok) return fail("google_throttled", back);

  let profile;
  try {
    profile = await exchangeCode({ code, verifier: saved.verifier, nonce: saved.nonce, redirectUri: `${await appUrl()}/api/auth/google/callback` });
  } catch (e) {
    if (e instanceof GoogleAuthError && e.code === "email_unverified") return fail("google_unverified", back);
    console.error("[google] sign-in failed", e);
    return fail("google_failed", back);
  }

  const result = await resolveGoogleIdentity(profile, { role: saved.role, timezone: saved.tz });

  if (result.kind === "inactive") return fail(result.status === "suspended" ? "account_suspended" : "account_deactivated");

  if (result.kind === "needs_application") {
    const res = NextResponse.redirect(new URL("/sign-up?role=psychologist&google=1", req.url));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth/google" });
    res.cookies.set(GOOGLE_PENDING_COOKIE, signPending(profile), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: PENDING_MAX_AGE_SECONDS,
    });
    return res;
  }

  await createSession(result.userId);
  const db = await getDb();
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, result.userId));
  if (!result.created) await logActivity({ actorId: result.userId, action: "auth.login", entityType: "user", entityId: result.userId, metadata: { via: "google" } });

  const dest = result.created ? `${HOME_FOR_ROLE.client}?welcome=1` : safeNext(saved.next, result.role);
  const res = NextResponse.redirect(new URL(dest, req.url));
  res.cookies.delete({ name: STATE_COOKIE, path: "/api/auth/google" });
  return res;
}
