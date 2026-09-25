"use client";

import { useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const SETSESSION_TIMEOUT_MS = 2000;

export function LoginClient({ error, from }: { error?: string; from?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState(error ?? "");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? "Sign in failed. Try again.");
        return;
      }
      // Dual-write: HTTP cookies are set on the response (for middleware);
      // setSession() writes to the browser client's storage. Race the
      // opportunistic refresh call against a 2s ceiling so the button can't hang.
      if (body.access_token && body.refresh_token) {
        const supabase = createBrowserSupabaseClient();
        if (supabase) {
          await Promise.race([
            supabase.auth
              .setSession({
                access_token: body.access_token,
                refresh_token: body.refresh_token,
              })
              .catch(() => undefined),
            new Promise<void>((resolve) => setTimeout(resolve, SETSESSION_TIMEOUT_MS)),
          ]);
        }
      }
      // Honor ?from=<path> when the middleware (or the profile icon / banner)
      // deep-linked us here. Falls back to "/" when missing. The page-level
      // server component already filtered `from` through safeInternalPath.
      window.location.replace(from || "/");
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
          <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
            Sign in
          </h1>
          <p className="text-sm text-on-surface-variant mb-6">
            Welcome back. Sign in to sync your profile.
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
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-surface-container-high rounded-xl px-4 py-3 text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">
                  Password
                </label>
                <Link
                  href="/auth/reset-password"
                  className="text-xs text-on-surface-variant/70 hover:text-primary transition-colors"
                >
                  Forgot?
                </Link>
              </div>
              <input
                id="password"
                type="password"
                required
                value={password}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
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
              disabled={loading || !email || !password}
              className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
            >
              {loading ? "Signing in…" : "Sign in →"}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-outline-variant/15 text-center">
            <p className="text-xs text-on-surface-variant/60 mb-2">
              No account yet?
            </p>
            <Link
              href={from ? `/welcome?from=${encodeURIComponent(from)}` : "/welcome"}
              className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
            >
              Create an account
              <span className="material-symbols-outlined text-base">arrow_forward</span>
            </Link>
          </div>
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
