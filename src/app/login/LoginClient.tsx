"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const RESEND_COOLDOWN_S = 30;

export function LoginClient({ error }: { error?: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [formError, setFormError] = useState(error ?? "");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setLoading(true);

    try {
      // Check invite list before spending an OTP send (noop when BETA_INVITE_ONLY is off)
      const check = await fetch("/api/auth/invite-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!check.ok) throw new Error(`invite-check failed: ${check.status}`);
      const { allowed } = await check.json() as { allowed: boolean };
      if (!allowed) {
        setFormError("You're not on the beta list yet. Request access at thewindmarket.com.");
        return;
      }

      const supabase = createBrowserSupabaseClient();
      const { error: authError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          // Supabase requires this origin in Auth > URL Config > Redirect URLs
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (authError) {
        setFormError(authError.message);
        return;
      }
      setSent(true);
      setCooldown(RESEND_COOLDOWN_S);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">

        {/* Wordmark */}
        <Link href="/" className="flex items-center gap-2 mb-10 justify-center">
          <span className="material-symbols-outlined text-primary text-3xl">waves</span>
          <span className="text-xl font-black text-primary tracking-wide uppercase font-headline">
            The Wind Market
          </span>
        </Link>

        <div className="glass-card rounded-2xl p-8">
          {!sent ? (
            <>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Sign in
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                We&apos;ll email you a sign-in link. No password needed.
              </p>

              <form onSubmit={handleSubmit} className="space-y-4">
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
                    {formError === "invalid-link"
                      ? "This link is expired or already used. Request a new one."
                      : formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {loading ? "Sending…" : "Send sign-in link →"}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-4">
                <span className="material-symbols-outlined text-primary">mail</span>
              </div>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Check your inbox
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                We sent a sign-in link to <span className="text-on-surface font-medium">{email}</span>. Click it to continue — the link expires in 1 hour.
              </p>

              <button
                onClick={handleSubmit as unknown as React.MouseEventHandler}
                disabled={cooldown > 0}
                className="w-full border border-outline-variant/30 text-on-surface-variant font-medium rounded-full py-3 transition-opacity hover:opacity-80 disabled:opacity-40 text-sm"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend link"}
              </button>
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
