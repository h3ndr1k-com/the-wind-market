"use client";

import { useEffect, useMemo, useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { useSportMode, SportMode } from "@/components/providers/sport-mode-provider";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { CURRENCIES } from "@/lib/currencies";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const IATA_RE = /^[A-Z]{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const SETSESSION_TIMEOUT_MS = 2000;

const SPORTS: { value: SportMode; label: string; emoji: string }[] = [
  { value: "kite", label: "Kite", emoji: "🪁" },
  { value: "wing", label: "Wing", emoji: "🪽" },
  { value: "windsurf", label: "Windsurf", emoji: "🏄" },
];

// Curated subset shown first in the currency picker (kiter-relevant majors).
// Everything else from CURRENCIES is appended below in alphabetical order.
const TOP_CURRENCIES = ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "ZAR", "BRL", "MXN"];

export function WelcomeClient({
  from,
  initialEmail,
}: {
  from?: string;
  initialEmail?: string;
}) {
  const router = useRouter();
  const { setProfile, profile, user, mounted } = useProfile();
  const { sportMode, setSportMode } = useSportMode();

  // Bounce returning users who've already finished onboarding. Invitees
  // arrive authed but without a completed profile — they need to see the
  // form to set their password + preferences. Without the completedAt
  // condition, the original `if (mounted && user)` bounce kicked invitees
  // straight to / before they could set a password, leaving them locked
  // out on next sign-in.
  useEffect(() => {
    if (mounted && user && profile.completedAt) router.replace(from || "/");
  }, [mounted, user, profile.completedAt, router, from]);

  const [airport, setAirport] = useState("");
  // null = user never touched the picker → store null in preferences so
  // useCurrency's auto-detection (home base → locale → origin) can run.
  // Only write an explicit code when the user deliberately picks one.
  const [currency, setCurrency] = useState<string | null>(null);
  const [budget, setBudget] = useState<string>("800");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  // Invitee mode: arrived authed via /auth/confirm. We use updateUser instead
  // of /api/auth/signup (their auth.users row already exists), and the email
  // field is read-only — pre-filled from the invite, can't be changed here.
  const isInvitee = !!user || !!initialEmail;

  const orderedCurrencies = useMemo(() => {
    const top = TOP_CURRENCIES
      .map((code) => CURRENCIES.find((c) => c.code === code))
      .filter((c): c is (typeof CURRENCIES)[number] => Boolean(c));
    const rest = CURRENCIES
      .filter((c) => !TOP_CURRENCIES.includes(c.code))
      .sort((a, b) => a.code.localeCompare(b.code));
    return { top, rest };
  }, []);

  const currencySymbol = useMemo(
    () => CURRENCIES.find((c) => c.code === currency)?.symbol ?? "$",
    [currency],
  );

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!IATA_RE.test(airport)) {
      errs.airport = "Pick your home city from the list.";
    }
    const budgetNum = Number(budget);
    if (!Number.isFinite(budgetNum) || budgetNum < 100 || budgetNum > 10000) {
      errs.budget = "Pick a budget between 100 and 10,000.";
    }
    if (!EMAIL_RE.test(email.trim())) {
      errs.email = "Enter a valid email address.";
    }
    if (password.length < MIN_PASSWORD) {
      errs.password = `At least ${MIN_PASSWORD} characters.`;
    }
    return errs;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    const budgetNum = Number(budget);
    const emailNorm = email.trim().toLowerCase();

    // Persist profile data to localStorage immediately. After signup creates
    // the auth user and signs them in, useProfile.loadAuthedProfile on the
    // next page mount sees LS data + no Supabase row → migrates it via the
    // existing "new user" branch.
    setSportMode(sportMode);
    setProfile((prev) => ({
      ...prev,
      homeAirport: airport,
      email: emailNorm,
      completedAt: prev.completedAt ?? new Date().toISOString(),
      notifications: {
        ...prev.notifications,
        // Field is named *Usd for legacy reasons. The number stored here is in
        // the user's selected currency (`preferences.currency`); display code
        // formats with that currency, so the visible price stays correct.
        maxFlightPriceUsd: budgetNum,
        watchAirport: prev.notifications.watchAirport || airport,
      },
      preferences: {
        ...prev.preferences,
        currency,
      },
    }));

    try {
      const supabase = createBrowserSupabaseClient();

      if (isInvitee) {
        // Invitee path: auth.users row already exists. Set the password via
        // /api/auth/set-password — a server-side endpoint that reads the
        // session from the HTTP cookie and uses the service-role admin client
        // to update encrypted_password. We deliberately DO NOT call
        // supabase.auth.updateUser() here: that path hangs in Brave (shields
        // up), Arc, and Safari private mode because the browser SDK can't
        // reliably read its session state. The HTTP cookie is always
        // readable server-side, so this route works regardless of browser.
        const setPwRes = await fetch("/api/auth/set-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ password }),
        });
        if (!setPwRes.ok) {
          const errBody = await setPwRes.json().catch(() => ({}));
          if (setPwRes.status === 401) {
            setErrors({
              form: "Your invite session expired. Click the link in the email again, or reset your password at /auth/reset-password.",
            });
          } else {
            setErrors({ form: errBody.error ?? "Couldn't set your password. Try again." });
          }
          return;
        }
        // Refresh the session so middleware sees the new password's signed
        // tokens on the next navigation. Failure here isn't fatal — the
        // password is already set, the user can sign in normally afterwards.
        const signinRes = await fetch("/api/auth/signin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: emailNorm, password }),
        });
        if (signinRes.ok) {
          const body = await signinRes.json().catch(() => ({}));
          if (supabase && body.access_token && body.refresh_token) {
            await Promise.race([
              supabase.auth
                .setSession({
                  access_token: body.access_token,
                  refresh_token: body.refresh_token,
                })
                .catch(() => undefined),
              new Promise<void>((resolve) =>
                setTimeout(resolve, SETSESSION_TIMEOUT_MS),
              ),
            ]);
          }
        }
        window.location.replace(from || "/profile");
        return;
      }

      // Signup path: anonymous visitor, create a new auth.users row.
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailNorm, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          setErrors({ email: body.error });
        } else {
          setErrors({ form: body.error ?? "Sign up failed. Try again." });
        }
        return;
      }

      // Public signup never returns a session — ownership is proven by the
      // confirmation email. Profile prefs are already in localStorage and
      // migrate after /auth/callback.
      setPendingEmail(emailNorm);
      return;
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : "Something went wrong. Try again." });
    } finally {
      setSubmitting(false);
    }
  }

  if (pendingEmail) {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
        <div className="w-full max-w-md text-center">
          <div className="text-4xl mb-3">✉️</div>
          <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
            Check your email
          </h1>
          <p className="text-sm text-on-surface-variant/80">
            We sent a confirmation link to <span className="font-medium text-on-surface">{pendingEmail}</span>.
            Open it to verify you own that address — you&apos;ll be signed in after you click.
          </p>
          <p className="mt-4 text-xs text-on-surface-variant/60">
            Wrong address? Refresh and try again, or{" "}
            <Link href="/login" className="text-primary hover:text-primary/80 font-medium">
              sign in
            </Link>{" "}
            once you&apos;ve confirmed.
          </p>
        </div>
      </main>
    );
  }

  // Returning users with a finished profile get bounced by the useEffect
  // above. Everyone else (anonymous signups + invitees mid-onboarding) sees
  // the form. We do NOT gate render on `mounted` here — that flag depends on
  // a /api/profile/load round-trip that can stall for brand-new users, and
  // we'd be back to the spinner-stuck bug /auth/setup had.
  if (mounted && user && profile.completedAt) return null;

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="text-4xl mb-3">🪁</div>
          <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
            {isInvitee ? "Welcome to the beta!" : "Create your account"}
          </h1>
          <p className="text-sm text-on-surface-variant/80">
            {isInvitee
              ? "Set your password and a few quick preferences so we can show you the best wind for your money."
              : "We use this to show the best wind for your money — personalized to your home city, sport, and budget."}
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-on-surface mb-2">Sport</label>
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
            <label className="block text-sm font-medium text-on-surface mb-2">Home city</label>
            <AirportAutocomplete
              value={airport}
              onChange={setAirport}
              placeholder="Type a city — e.g. Berlin, Cape Town, Tarifa"
              className="w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
            />
            {errors.airport ? (
              <p className="mt-1 text-xs text-red-400">{errors.airport}</p>
            ) : (
              <p className="mt-1 text-xs text-on-surface-variant/60">
                Type your home city and pick from the list. We&apos;ll use the matching airport as your default flight origin.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="budget" className="block text-sm font-medium text-on-surface mb-2">
              Trip budget
            </label>
            <div className="flex gap-2">
              <select
                aria-label="Currency"
                value={currency ?? ""}
                onChange={(e) => setCurrency(e.target.value === "" ? null : e.target.value)}
                className="px-3 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface text-sm focus:outline-none focus:border-primary"
              >
                <option value="">Auto</option>
                <optgroup label="Common">
                  {orderedCurrencies.top.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.symbol} · {c.code}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="All currencies">
                  {orderedCurrencies.rest.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.symbol} · {c.code}
                    </option>
                  ))}
                </optgroup>
              </select>
              <div className="relative flex-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant/60">
                  {currencySymbol}
                </span>
                <input
                  id="budget"
                  type="number"
                  inputMode="numeric"
                  min={100}
                  max={10000}
                  step={50}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="800"
                  className="w-full pl-12 pr-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
                />
              </div>
            </div>
            {errors.budget ? (
              <p className="mt-1 text-xs text-red-400">{errors.budget}</p>
            ) : (
              <p className="mt-1 text-xs text-on-surface-variant/60">
                Max round-trip flight price you&apos;d consider. We use this to rank spots.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-on-surface mb-2">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              readOnly={isInvitee}
              className={`w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary ${
                isInvitee ? "opacity-60 cursor-not-allowed" : ""
              }`}
            />
            {isInvitee && (
              <p className="mt-1 text-xs text-on-surface-variant/60">
                The email your invite was sent to.
              </p>
            )}
            {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email}</p>}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-on-surface mb-2">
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
            {errors.password ? (
              <p className="mt-1 text-xs text-red-400">{errors.password}</p>
            ) : (
              <p className="mt-1 text-xs text-on-surface-variant/60">
                Pick something you&apos;ll remember. You can change it later.
              </p>
            )}
          </div>

          {errors.form && (
            <p className="text-sm text-red-400 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-base">error</span>
              {errors.form}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full px-6 py-3 rounded-xl bg-primary text-on-primary font-semibold transition hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {submitting ? "Creating account…" : "Create account →"}
          </button>

          <div className="text-center">
            <p className="text-xs text-on-surface-variant/60">
              Already have an account?{" "}
              <Link href="/login" className="text-primary hover:text-primary/80 font-medium">
                Sign in
              </Link>
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}
