"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const MIN_PASSWORD = 8;

// User lands here from a Supabase password-reset email. The Supabase client
// auto-detects the access_token / refresh_token in the URL hash on mount and
// establishes a session (detectSessionInUrl is on by default for browser
// clients). We then expose a "set new password" form that calls updateUser.
export function UpdatePasswordClient() {
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(false);

  // Wait one tick for Supabase's URL-hash session detection to run, then
  // confirm we have a session. If not, the link was bad/expired and we surface
  // a useful error instead of silently failing the updateUser call.
  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    let cancelled = false;
    if (!supabase) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no Supabase client on this page: resolve the session check immediately instead of waiting forever.
      setHasSession(false);
      setReady(true);
      return;
    }
    const check = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      setHasSession(!!session);
      setReady(true);
    };
    // 250ms gives the SDK enough time to parse the URL hash and write storage.
    const t = setTimeout(check, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (password.length < MIN_PASSWORD) {
      setFormError(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password !== confirm) {
      setFormError("Passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) {
        setFormError("Auth is not configured in this environment.");
        return;
      }

      // Pull the email from the recovery session BEFORE updateUser invalidates
      // it. We use it to re-sign-in below so the HTTP auth cookies get written
      // — without that step the user has a browser session but no cookies,
      // and middleware would bounce them to /login on the next navigation.
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user?.email) {
        setFormError("Recovery session expired. Request a new reset link.");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setFormError(updateError.message);
        return;
      }

      // Sign in fresh with the new password. This populates the HTTP auth
      // cookies via Set-Cookie on the /api/auth/signin response so middleware
      // sees the user on subsequent requests.
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, password }),
      });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.access_token && body.refresh_token) {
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
      }

      setDone(true);
      setTimeout(() => window.location.replace("/"), 800);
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
          {!ready ? (
            <div className="flex items-center justify-center py-8">
              <div className="h-6 w-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
            </div>
          ) : !hasSession ? (
            <>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
                Link expired
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                This reset link is invalid or has already been used. Request a new one to continue.
              </p>
              <Link
                href="/auth/reset-password"
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
              >
                Request a new link
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </Link>
            </>
          ) : done ? (
            <>
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-4">
                <span className="material-symbols-outlined text-primary">check_circle</span>
              </div>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
                Password updated
              </h1>
              <p className="text-sm text-on-surface-variant">
                Taking you to the home page…
              </p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Set a new password
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                Pick something you&apos;ll remember.
              </p>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-2">
                    New password
                  </label>
                  <input
                    id="password"
                    type="password"
                    required
                    autoFocus
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full bg-surface-container-high rounded-xl px-4 py-3 text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow"
                  />
                </div>
                <div>
                  <label htmlFor="confirm" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-2">
                    Confirm password
                  </label>
                  <input
                    id="confirm"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Type it again"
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
                  disabled={loading || !password || !confirm}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {loading ? "Saving…" : "Save new password →"}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
