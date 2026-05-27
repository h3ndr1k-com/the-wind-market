// Validate a `from` redirect param before sending the user to it. Returns the
// path if it's a safe internal route, null otherwise. Prevents:
//   • Open-redirect attacks via protocol-relative URLs (//evil.com)
//   • Backslash escapes that some browsers parse as protocol-relative (/\evil)
//   • Auth-flow loops (redirecting back into /login or /welcome after signin)
//
// Used by the post-signin redirect in LoginClient and WelcomeClient — both
// honor `?from=<path>` and fall back to "/" when missing or unsafe.
export function safeInternalPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (raw === "/login" || raw.startsWith("/login?") || raw.startsWith("/login/")) return null;
  if (raw === "/welcome" || raw.startsWith("/welcome?") || raw.startsWith("/welcome/")) return null;
  return raw;
}
