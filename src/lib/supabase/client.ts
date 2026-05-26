import { createBrowserClient } from "@supabase/ssr";

export function createBrowserSupabaseClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // PKCE binds the OTP to a stored code_verifier; verifyOtp doesn't
      // consult it, so 6-digit code entry fails. Implicit flow generates
      // a standalone OTP that verifies directly.
      auth: { flowType: "implicit" },
    }
  );
}
