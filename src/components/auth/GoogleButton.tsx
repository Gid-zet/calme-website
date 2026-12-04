"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** "Continue with Google": a plain link to the server route that starts the OAuth flow. */
export function GoogleButton({ role = "client", next, label = "Continue with Google" }: { role?: "client" | "psychologist"; next?: string; label?: string }) {
  const tz = useSyncExternalStore(noop, () => Intl.DateTimeFormat().resolvedOptions().timeZone || "", () => "");
  const qs = new URLSearchParams({ role, ...(next ? { next } : {}), ...(tz ? { tz } : {}) });
  return (
    <div className="grid gap-2">
      {/* A full page navigation, not a client-side route change: the flow leaves the site. */}
      <Link href={`/api/auth/google?${qs}`} prefetch={false} className="btn btn-white w-full justify-center">
        <svg viewBox="0 0 24 24" aria-hidden>
          <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
          <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.6H2.1v2.9A11 11 0 0 0 12 23z" />
          <path fill="#FBBC05" d="M5.8 14c-.2-.7-.4-1.4-.4-2.1s.1-1.4.4-2.1V7H2.1a11 11 0 0 0 0 9.9z" />
          <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
        </svg>
        {label}
      </Link>
      <p className="text-center text-xs text-ink-2">
        By continuing with Google you agree to the{" "}
        <Link href="/terms-of-service" target="_blank" className="font-semibold underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy-policy" target="_blank" className="font-semibold underline">
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-3 text-sm font-semibold text-ink-2">
      <span className="h-px flex-1 bg-ink/20" /> or <span className="h-px flex-1 bg-ink/20" />
    </div>
  );
}
