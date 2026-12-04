/** Messages for ?error= codes the Google flow redirects back with. Unknown codes show nothing. */
export const AUTH_ERRORS: Record<string, string> = {
  google_unavailable: "Google sign-in isn't available right now. Please use your email and password.",
  google_cancelled: "Google sign-in was cancelled. You can try again, or use your email and password.",
  google_expired: "That Google sign-in took too long or was already used. Please try again.",
  google_throttled: "Too many sign-in attempts. Please wait a few minutes and try again.",
  google_unverified: "Your Google account's email isn't verified, so we can't use it. Verify it with Google, or sign up with email.",
  google_failed: "We couldn't complete Google sign-in. Please try again.",
  account_suspended: "This account is suspended. Please contact support@cal-me.org if you think this is a mistake.",
  account_deactivated: "This account has been deactivated. Please contact support@cal-me.org to reactivate it.",
};

export function authError(code: unknown) {
  return typeof code === "string" ? AUTH_ERRORS[code] : undefined;
}
