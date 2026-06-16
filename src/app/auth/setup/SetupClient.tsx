"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useProfile } from "@/hooks/useProfile";
import { useSportMode, type SportMode } from "@/components/providers/sport-mode-provider";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";

const MIN_PASSWORD = 8;

const SPORTS: { value: SportMode; label: string; emoji: string }[] = [
  { value: "kite", label: "Kite", emoji: "🪁" },
  { value: "wing", label: "Wing", emoji: "🪽" },
  { value: "windsurf", label: "Windsurf", emoji: "🏄" },
];

// Shown to users arriving via a Supabase invite link. They already have an
// auth.users row (created by the invite) but no password. This page lets them
// set a password and quick preferences before hitting the app.
export function SetupClient({ email }: { email?: string }) {
  const { setProfile } = useProfile();
  const { sportMode, setSportMode } = useSportMode();

  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [airport, setAirport] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(false);

  // Verify the session from /auth/confirm's cookies is readable in the browser.
  // Previously this waited on useProfile.mounted, but that flag depends on a
  // /api/profile/load round-trip that for a brand-new invited user can stall
  // (no row exists yet, then an immediate POST to /api/profile/save races the
  // RLS-by-cookie path). When the dependency chain hung, the spinner showed
  // forever with no console error. The browser supabase client is a singleton
  // and reads cookies synchronously, so there's nothing to wait on here.
  useEffect(() => {
    let cancelled = false;
    const supabase = createBrowserSupabaseClient();
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (cancelled) return;
        setHasSession(!!session);
        setReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Treat any unexpected failure as "no session" — the user sees the
        // "Invite link expired" copy instead of a spinner trapped forever.
        setHasSession(false);
        setReady(true);
      });
    return () => {
      cancelled = true;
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

      // Grab the email from the live session in case the URL param is stale.
      const { data: { user } } = await supabase.auth.getUser();
      const userEmail = user?.email ?? email;
      if (!userEmail) {
        setFormError("Session expired — ask for a new invite link.");
        return;
      }

      // Set the password on their account.
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) {
        setFormError(updateErr.message);
        return;
      }

      // Save quick preferences to localStorage so the app is personalized
      // from the first page load.
      if (airport) {
        setProfile((prev) => ({
          ...prev,
          homeAirport: airport,
          email: userEmail.toLowerCase(),
          completedAt: prev.completedAt ?? new Date().toISOString(),
          notifications: {
            ...prev.notifications,
            watchAirport: prev.notifications.watchAirport || airport,
          },
        }));
      }

      // Fresh sign-in so the HTTP auth cookies are written. Without this,
      // middleware doesn't see the session on the next navigation.
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail.toLowerCase(), password }),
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
      // Land on /profile so the user finishes the rest of their setup (name,
      // skill, notifications, gear) instead of bouncing to the homepage and
      // seeing the "Complete your profile" banner prompt them to navigate
      // here themselves. /auth/setup intentionally collects the minimum
      // (password + sport + airport); /profile is the comprehensive form.
      setTimeout(() => window.location.replace("/profile"), 800);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!ready) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="h-6 w-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
      </main>
    );
  }

  if (!hasSession) {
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
            <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
              Invite link expired
            </h1>
            <p className="text-sm text-on-surface-variant mb-6">
              This link has expired or already been used. Ask the team for a new invite.
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (done) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm">
          <div className="glass-card rounded-2xl p-8 text-center">
            <div className="text-4xl mb-4">🪁</div>
            <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
              You&apos;re in!
            </h1>
            <p className="text-sm text-on-surface-variant">Taking you to the app…</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="text-4xl mb-3">🪁</div>
          <h1 className="text-3xl font-headline font-black text-on-surface mb-2">
            Welcome to the beta!
          </h1>
          <p className="text-sm text-on-surface-variant/80">
            Set a password so you can sign back in any time.
          </p>
          {email && (
            <p className="mt-2 text-xs text-on-surface-variant/40">{email}</p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-on-surface mb-2">
              What do you ride?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {SPORTS.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setSportMode(s.value)}
                  className={`px-3 py-3 rounded-xl border text-sm font-medium transition ${
                    sportMode === s.value
                      ? "border-primary bg-primary/15 text-on-surface"
                      : "border-outline-variant/40 bg-surface-container/40 text-on-surface-variant hover:border-outline-variant"
                  }`}
                >
                  <div className="text-xl mb-1">{s.emoji}</div>
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-on-surface mb-2">
              Home city{" "}
              <span className="text-on-surface-variant/40 font-normal">(optional)</span>
            </label>
            <AirportAutocomplete
              value={airport}
              onChange={setAirport}
              placeholder="Type your city — e.g. London, Cape Town"
              className="w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
            />
            <p className="mt-1 text-xs text-on-surface-variant/60">
              Used as your default flight origin.
            </p>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-on-surface mb-2"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label
              htmlFor="confirm"
              className="block text-sm font-medium text-on-surface mb-2"
            >
              Confirm password
            </label>
            <input
              id="confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Type it again"
              className="w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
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
            className="w-full px-6 py-3 rounded-xl bg-primary text-on-primary font-semibold transition hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Setting up…" : "Get started →"}
          </button>

          <p className="text-center text-xs text-on-surface-variant/50">
            You can update these any time in your{" "}
            <Link href="/profile" className="text-primary hover:text-primary/80">
              profile
            </Link>
            .
          </p>
        </form>
      </div>
    </main>
  );
}
