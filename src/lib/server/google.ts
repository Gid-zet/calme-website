import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Google sign-in (OpenID Connect, authorization-code flow with PKCE). No SDK: two HTTPS calls.
 * Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; the redirect URI is APP_URL + /api/auth/google/callback.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export const b64url = (buf: Buffer) => buf.toString("base64url");
export const randomString = () => b64url(randomBytes(32));
export const pkceChallenge = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function googleAuthUrl(opts: { state: string; verifier: string; nonce: string; redirectUri: string }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: opts.state,
    nonce: opts.nonce,
    code_challenge: pkceChallenge(opts.verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

export type GoogleProfile = { sub: string; email: string; name: string; picture?: string };

export class GoogleAuthError extends Error {
  constructor(public code: "exchange_failed" | "invalid_token" | "email_unverified") {
    super(code);
  }
}

/** Exchanges the code and validates the ID token. The token comes straight from Google's token endpoint over TLS,
 * so per OIDC Core §3.1.3.7 the TLS connection authenticates the issuer; we still check iss, aud, exp and nonce. */
export async function exchangeCode(opts: { code: string; verifier: string; nonce: string; redirectUri: string }): Promise<GoogleProfile> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: opts.code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: opts.redirectUri,
      grant_type: "authorization_code",
      code_verifier: opts.verifier,
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    console.error(`[google] token exchange failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    throw new GoogleAuthError("exchange_failed");
  }
  const body = (await res.json()) as { id_token?: string };
  return parseIdToken(body.id_token ?? "", opts.nonce);
}

export function parseIdToken(idToken: string, nonce: string, now = Date.now()): GoogleProfile {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new GoogleAuthError("invalid_token");
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new GoogleAuthError("invalid_token");
  }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const ok =
    ISSUERS.includes(String(claims.iss)) &&
    aud.includes(process.env.GOOGLE_CLIENT_ID) &&
    typeof claims.exp === "number" &&
    claims.exp * 1000 > now - 60_000 &&
    typeof claims.nonce === "string" &&
    safeEqual(claims.nonce, nonce) &&
    typeof claims.sub === "string" &&
    claims.sub.length > 0 &&
    typeof claims.email === "string";
  if (!ok) throw new GoogleAuthError("invalid_token");
  if (claims.email_verified !== true && claims.email_verified !== "true") throw new GoogleAuthError("email_unverified");
  const email = String(claims.email).trim().toLowerCase();
  const name = String(claims.name ?? "").trim() || email.split("@")[0];
  return { sub: String(claims.sub), email, name: name.slice(0, 100), picture: typeof claims.picture === "string" ? claims.picture : undefined };
}

/* ── A short-lived, signed hand-off for psychologists who still need to fill in the professional application ── */

export const GOOGLE_PENDING_COOKIE = "calme_google_signup";
const PENDING_MINUTES = 30;

function pendingKey() {
  // Derived from the client secret so no extra configuration is needed; rotating the secret invalidates hand-offs.
  return createHash("sha256").update(`calme:google-pending:${process.env.GOOGLE_CLIENT_SECRET ?? ""}`).digest();
}

export function signPending(p: GoogleProfile, now = Date.now()) {
  const payload = b64url(Buffer.from(JSON.stringify({ sub: p.sub, email: p.email, name: p.name, exp: now + PENDING_MINUTES * 60_000 })));
  return `${payload}.${b64url(createHmac("sha256", pendingKey()).update(payload).digest())}`;
}

export function verifyPending(value: string | undefined, now = Date.now()): GoogleProfile | null {
  if (!value || value.length > 2000) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig) return null;
  const expected = b64url(createHmac("sha256", pendingKey()).update(payload).digest());
  if (!safeEqual(sig, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof p.exp !== "number" || p.exp < now || typeof p.sub !== "string" || typeof p.email !== "string") return null;
    return { sub: p.sub, email: p.email, name: String(p.name ?? "") };
  } catch {
    return null;
  }
}

export const PENDING_MAX_AGE_SECONDS = PENDING_MINUTES * 60;
