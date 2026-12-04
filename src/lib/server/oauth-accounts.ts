import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { oauthAccounts, sessions, users } from "@/db/schema";
import { logActivity } from "./audit";
import type { GoogleProfile } from "./google";

export type GoogleResolution =
  | { kind: "user"; userId: string; role: "client" | "psychologist" | "admin"; created: boolean }
  | { kind: "needs_application" } // a new psychologist: must complete the professional application first
  | { kind: "inactive"; status: "suspended" | "deactivated" };

/**
 * Decide what a verified Google identity means for CalMe. Never creates an admin, and never trusts a role from Google.
 *  1. Already linked (same Google "sub") → that user.
 *  2. An account with the same email exists → link it. If that account never proved its email, its password is
 *     cleared and its sessions ended first: whoever registered it without owning the inbox must not keep access
 *     (pre-account-takeover defence). Google has verified the email, so the account becomes verified.
 *  3. Otherwise: a new client account, or — for psychologists — a hand-off to the professional application.
 */
export async function resolveGoogleIdentity(p: GoogleProfile, opts: { role: "client" | "psychologist"; timezone: string }): Promise<GoogleResolution> {
  const db = await getDb();
  const [linked] = await db
    .select({ userId: oauthAccounts.userId, id: oauthAccounts.id })
    .from(oauthAccounts)
    .where(and(eq(oauthAccounts.provider, "google"), eq(oauthAccounts.providerUserId, p.sub)))
    .limit(1);

  if (linked) {
    const [u] = await db.select({ id: users.id, role: users.role, status: users.status }).from(users).where(eq(users.id, linked.userId));
    if (u.status !== "active") return { kind: "inactive", status: u.status };
    await db.update(oauthAccounts).set({ lastUsedAt: new Date(), email: p.email }).where(eq(oauthAccounts.id, linked.id));
    return { kind: "user", userId: u.id, role: u.role, created: false };
  }

  const [existing] = await db.select().from(users).where(eq(users.email, p.email)).limit(1);
  if (existing) {
    if (existing.status !== "active") return { kind: "inactive", status: existing.status };
    await db.transaction(async (tx) => {
      if (!existing.emailVerifiedAt) {
        await tx.update(users).set({ passwordHash: null, emailVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, existing.id));
        await tx.delete(sessions).where(eq(sessions.userId, existing.id));
      }
      await tx.insert(oauthAccounts).values({ provider: "google", providerUserId: p.sub, userId: existing.id, email: p.email, lastUsedAt: new Date() });
    });
    await logActivity({ actorId: existing.id, action: "auth.google_linked", entityType: "user", entityId: existing.id, metadata: { wasVerified: Boolean(existing.emailVerifiedAt) } });
    return { kind: "user", userId: existing.id, role: existing.role, created: false };
  }

  if (opts.role === "psychologist") return { kind: "needs_application" };

  const user = await db.transaction(async (tx) => {
    const [u] = await tx
      .insert(users)
      .values({
        email: p.email,
        name: p.name,
        role: "client", // fixed here: Google sign-up never grants another role
        passwordHash: null,
        emailVerifiedAt: new Date(),
        termsAcceptedAt: new Date(),
        timezone: opts.timezone,
      })
      .returning({ id: users.id });
    await tx.insert(oauthAccounts).values({ provider: "google", providerUserId: p.sub, userId: u.id, email: p.email, lastUsedAt: new Date() });
    return u;
  });
  await logActivity({ actorId: user.id, action: "auth.signup", entityType: "user", entityId: user.id, metadata: { role: "client", via: "google" } });
  return { kind: "user", userId: user.id, role: "client", created: true };
}

/** Is this Google identity already tied to an account? (Used when a psychologist finishes the application.) */
export async function googleIdentityTaken(sub: string, email: string) {
  const db = await getDb();
  const [a] = await db.select({ id: oauthAccounts.id }).from(oauthAccounts).where(and(eq(oauthAccounts.provider, "google"), eq(oauthAccounts.providerUserId, sub))).limit(1);
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  return Boolean(a || u);
}
