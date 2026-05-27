"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const RESEND_COOLDOWN_S = 30;

export function LoginClient({ error }: { error?: string }) {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [formError, setFormError] = useState(error ?? "");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendCode(targetEmail: string) {
    setFormError("");
    setLoading(true);
    try {
      const check = await fetch("/api/auth/invite-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      if (!check.ok) throw new Error(`invite-check failed: ${check.status}`);
      const { allowed } = await check.json() as { allowed: boolean };
      if (!allowed) {
        setFormError("You're not on the beta list yet. Request access at thewindmarket.com.");
        return;
      }

      const supabase = createBrowserSupabaseClient();
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: targetEmail,
        // No emailRedirectTo — keeps this a pure OTP flow. With
        // emailRedirectTo set, Supabase binds the token to a magiclink
        // type that verifyOtp can't unlock from a separate tab.
      });

      if (authError) {
        setFormError(authError.message);
        return;
      }
      setStep("code");
      setCooldown(RESEND_COOLDOWN_S);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    await sendCode(email);
  }

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setLoading(true);
    try {
      // Verify on the server so the session cookies are written via
      // Set-Cookie on the response — guaranteed visible to the middleware
      // on the very next navigation. Browser-side cookie writes from
      // @supabase/ssr's verifyOtp race the window.location redirect.
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token: otp }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? "Verification failed. Try a fresh code.");
        return;
      }
      // Write the session into the browser client's own storage so getSession()
      // returns the user on every subsequent page mount. The server route already
      // set the HTTP cookies for middleware; this covers the client-side half.
      //
      // setSession() makes an opportunistic refresh-token round-trip to Supabase
      // with no built-in timeout — when that endpoint stalls, the button hangs
      // at "Verifying…" forever. The local-storage write inside setSession is
      // synchronous, so we race against a 2s ceiling: the next page reads the
      // session from storage whether the refresh resolved or not.
      if (body.access_token && body.refresh_token) {
        const supabase = createBrowserSupabaseClient();
        await Promise.race([
          supabase.auth
            .setSession({
              access_token: body.access_token,
              refresh_token: body.refresh_token,
            })
            .catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 2000)),
        ]);
      }
      window.location.replace("/profile");
      return;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">

        <Link href="/" className="flex items-center gap-2 mb-10 justify-center">
          <span className="material-symbols-outlined text-primary text-3xl">waves</span>
          <span className="text-xl font-black text-primary tracking-wide uppercase font-headline">
            The Wind Market
          </span>
        </Link>

        <div className="glass-card rounded-2xl p-8">
          {step === "email" ? (
            <>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Sign in
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                We&apos;ll email you a 6-digit code. No password needed.
              </p>

              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div>
                  <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-2">
                    Email address
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-surface-container-high rounded-xl px-4 py-3 text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow"
                  />
                </div>

                {formError && (
                  <p className="text-sm text-red-400 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-base">error</span>
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {loading ? "Sending…" : "Send code →"}
                </button>
              </form>

              <div className="mt-6 pt-6 border-t border-outline-variant/15 text-center">
                <p className="text-xs text-on-surface-variant/60 mb-2">
                  No account yet?
                </p>
                <Link
                  href="/welcome"
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
                >
                  Create an account
                  <span className="material-symbols-outlined text-base">arrow_forward</span>
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-4">
                <span className="material-symbols-outlined text-primary">mail</span>
              </div>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Enter your code
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                Sent a 6-digit code to{" "}
                <span className="text-on-surface font-medium">{email}</span>.
              </p>

              <form onSubmit={handleCodeSubmit} className="space-y-4">
                <div>
                  <label htmlFor="otp" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-2">
                    6-digit code
                  </label>
                  <input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    required
                    autoFocus
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="w-full bg-surface-container-high rounded-xl px-4 py-3 text-on-surface text-center text-2xl font-bold tracking-[0.4em] placeholder:text-on-surface-variant/40 placeholder:text-base placeholder:font-normal placeholder:tracking-normal border border-outline-variant/20 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow"
                  />
                </div>

                {formError && (
                  <p className="text-sm text-red-400 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-base">error</span>
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading || otp.length < 6}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {loading ? "Verifying…" : "Sign in →"}
                </button>
              </form>

              <div className="mt-3 space-y-1">
                <button
                  onClick={() => sendCode(email)}
                  disabled={cooldown > 0}
                  className="w-full border border-outline-variant/30 text-on-surface-variant font-medium rounded-full py-3 transition-opacity hover:opacity-80 disabled:opacity-40 text-sm"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
                <button
                  onClick={() => { setStep("email"); setOtp(""); setFormError(""); }}
                  className="w-full text-xs text-on-surface-variant/50 hover:text-on-surface-variant py-2 transition-colors"
                >
                  ← Use a different email
                </button>
              </div>
            </>
          )}
        </div>

        <p className="text-center text-xs text-on-surface-variant/50 mt-6">
          By signing in you agree to our{" "}
          <Link href="/terms" className="underline hover:text-on-surface-variant transition-colors">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline hover:text-on-surface-variant transition-colors">
            Privacy Policy
          </Link>.
        </p>
      </div>
    </main>
  );
}
