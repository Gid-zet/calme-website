import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GoogleAuthError, parseIdToken, pkceChallenge, signPending, verifyPending } from "./google";

// google.ts reads these at call time, so setting them here (before any test runs) is enough.
process.env.GOOGLE_CLIENT_ID = "client-123.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";

const NOW = Date.UTC(2026, 11, 4, 12);
const token = (claims: Record<string, unknown>) =>
  `${Buffer.from('{"alg":"RS256"}').toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const good = {
  iss: "https://accounts.google.com",
  aud: "client-123.apps.googleusercontent.com",
  exp: NOW / 1000 + 3600,
  nonce: "n-1",
  sub: "1098",
  email: "Ama@Example.com",
  email_verified: true,
  name: "Ama Mensah",
};

describe("parseIdToken", () => {
  it("accepts a valid token and normalises the email", () => {
    const p = parseIdToken(token(good), "n-1", NOW);
    assert.deepEqual(p, { sub: "1098", email: "ama@example.com", name: "Ama Mensah", picture: undefined });
  });
  it("rejects a token for another app, another issuer, a wrong nonce or an expired token", () => {
    for (const bad of [{ aud: "someone-else" }, { iss: "https://evil.example" }, { nonce: "other" }, { exp: NOW / 1000 - 3600 }, { sub: "" }]) {
      assert.throws(() => parseIdToken(token({ ...good, ...bad }), "n-1", NOW), (e) => e instanceof GoogleAuthError && e.code === "invalid_token");
    }
  });
  it("rejects an unverified Google email", () => {
    assert.throws(() => parseIdToken(token({ ...good, email_verified: false }), "n-1", NOW), (e) => e instanceof GoogleAuthError && e.code === "email_unverified");
  });
  it("rejects garbage", () => {
    assert.throws(() => parseIdToken("not-a-jwt", "n-1", NOW), GoogleAuthError);
  });
});

describe("pending psychologist hand-off", () => {
  it("round-trips, and expires after 30 minutes", () => {
    const v = signPending({ sub: "1098", email: "ama@example.com", name: "Ama" }, NOW);
    assert.equal(verifyPending(v, NOW + 60_000)?.email, "ama@example.com");
    assert.equal(verifyPending(v, NOW + 31 * 60_000), null);
  });
  it("rejects a tampered payload or signature", () => {
    const v = signPending({ sub: "1098", email: "ama@example.com", name: "Ama" }, NOW);
    const [payload, sig] = v.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "1", email: "admin@cal-me.org", name: "x", exp: NOW + 1e6 })).toString("base64url");
    assert.equal(verifyPending(`${forged}.${sig}`, NOW), null);
    assert.equal(verifyPending(`${payload}.AAAA`, NOW), null);
  });
});

describe("PKCE", () => {
  it("matches the RFC 7636 example", () => {
    assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});
