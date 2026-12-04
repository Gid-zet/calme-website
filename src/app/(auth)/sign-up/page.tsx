import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { authError } from "@/lib/auth-messages";
import { getActiveSpecializations, LANGUAGES } from "@/lib/server/catalog";
import { GOOGLE_PENDING_COOKIE, googleConfigured, verifyPending } from "@/lib/server/google";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  await connection(); // the specialisation list comes from the database at request time
  const [sp, specs, jar] = await Promise.all([searchParams, getActiveSpecializations(), cookies()]);
  // A psychologist who chose "Continue with Google" comes back here to finish the professional application.
  const pending = sp.google ? verifyPending(jar.get(GOOGLE_PENDING_COOKIE)?.value) : null;
  return (
    <SignUpForm
      initialRole={sp.role === "psychologist" || pending ? "psychologist" : "client"}
      specializations={specs}
      languages={LANGUAGES}
      googleEnabled={googleConfigured()}
      google={pending ? { name: pending.name, email: pending.email } : undefined}
      error={authError(sp.error) ?? (sp.google && !pending ? "Your Google sign-in has expired. Please choose “Continue with Google” again." : undefined)}
    />
  );
}

// Reads the URL (redirect target / role / status), so it renders at request time.
export const instant = false;
