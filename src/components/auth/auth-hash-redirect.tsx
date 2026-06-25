"use client";

import { useRef } from "react";

// Supabase invite + password-recovery emails using the implicit/legacy flow
// deliver tokens in the URL hash (#access_token=…&type=invite). When the user
// lands on any page that isn't built to read the hash, they fall through to
// middleware, get bounced to /login, and the hash is lost on the redirect.
// Server-side middleware can't fix this — URL hashes are client-only.
//
// This component runs during the very first render of the root layout, BEFORE
// any useEffect (and therefore before ProfileProvider lazily constructs the
// Supabase browser client and triggers detectSessionInUrl). If it sees an
// invite/recovery hash on the current URL, it force-navigates to the
// appropriate setup page with the hash preserved, where the SDK's
// detectSessionInUrl handler picks up the tokens and the page-level component
// already knows how to drive the rest of the flow.
//
// Companion to the middleware ?code= forward (PR #20): that one handles the
// PKCE flow (?code= in query string), this one handles the implicit flow
// (#access_token= in URL hash). Together they cover both Supabase auth flows.
export function AuthHashRedirect() {
  // Render-once guard. useRef survives the brief render that happens before
  // window.location.replace finishes scheduling the navigation.
  const handled = useRef(false);

  // Deliberate render-phase guard (see file header): this must run before any
  // effect so the auth hash is caught before ProfileProvider's effect builds the
  // Supabase client. The ref is a render-once latch for a fire-and-forget nav.
  // eslint-disable-next-line react-hooks/refs
  if (typeof window !== "undefined" && !handled.current) {
    handled.current = true;
    const hash = window.location.hash;
    if (hash && hash.length > 1) {
      const params = new URLSearchParams(hash.slice(1));
      const type = params.get("type");
      const hasToken = !!params.get("access_token");
      if (hasToken && (type === "invite" || type === "recovery")) {
        const target = type === "invite" ? "/auth/setup" : "/auth/update-password";
        if (window.location.pathname !== target) {
          // Full nav (not router.replace) so the new page sees the hash in
          // window.location and Supabase's detectSessionInUrl runs against it.
          window.location.replace(`${target}${hash}`);
        }
      }
    }
  }

  return null;
}
