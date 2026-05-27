"use client";

import { useEffect, useMemo, useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { useAuth } from "@/hooks/useAuth";
import { useSportMode, SportMode } from "@/components/providers/sport-mode-provider";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { CURRENCIES } from "@/lib/currencies";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const IATA_RE = /^[A-Z]{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_S = 30;
const SETSESSION_TIMEOUT_MS = 2000;

const SPORTS: { value: SportMode; label: string; emoji: string }[] = [
  { value: "kite", label: "Kite", emoji: "🪁" },
  { value: "wing", label: "Wing", emoji: "🪽" },
  { value: "windsurf", label: "Windsurf", emoji: "🏄" },
];

// Curated subset shown first in the currency picker (kiter-relevant majors).
// Everything else from CURRENCIES is appended below in alphabetical order.
const TOP_CURRENCIES = ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "ZAR", "BRL", "MXN"];

type Step = "form" | "otp";

export function WelcomeClient() {
  const router = useRouter();
  const { setProfile } = useProfile();
  const { user, loading: authLoading } = useAuth();
  const { sportMode, setSportMode } = useSportMode();

  // Authed users have no business on /welcome — they already have an account.
  // Bounce them to /profile so they can manage their existing data instead of
  // re-entering it. Wait for authLoading to settle first to avoid a flash.
  useEffect(() => {
    if (!authLoading && user) router.replace("/profile");
  }, [authLoading, user, router]);

  const [step, setStep] = useState<Step>("form");

  // Step 1 state — onboarding form
  const [airport, setAirport] = useState("");
  // null = user never touched the picker → store null in preferences so
  // useCurrency's auto-detection (home base → locale → origin) can run.
  // Only write an explicit code when the user deliberately picks one.
  const [currency, setCurrency] = useState<string | null>(null);
  const [budget, setBudget] = useState<string>("800");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Step 2 state — OTP entry
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [otpError, setOtpError] = useState("");
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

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
    return errs;
  }

  async function sendOtpFor(targetEmail: string): Promise<boolean> {
    const check = await fetch("/api/auth/invite-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: targetEmail }),
    });
    if (!check.ok) {
      setOtpError(`invite-check failed: ${check.status}`);
      return false;
    }
    const { allowed } = (await check.json()) as { allowed: boolean };
    if (!allowed) {
      setOtpError("You're not on the beta list yet. Request access at thewindmarket.com.");
      return false;
    }

    const supabase = createBrowserSupabaseClient();
    // No emailRedirectTo — pure OTP flow. See LoginClient.sendCode for rationale.
    const { error } = await supabase.auth.signInWithOtp({ email: targetEmail });
    if (error) {
      setOtpError(error.message);
      return false;
    }
    setCooldown(RESEND_COOLDOWN_S);
    return true;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    const budgetNum = Number(budget);
    const emailNorm = email.trim().toLowerCase();

    // Persist profile data to localStorage immediately. After the user verifies
    // OTP and lands authenticated on /, useProfile.loadAuthedProfile sees LS
    // data + no Supabase row → migrates it via the existing "new user" branch.
    setSportMode(sportMode);
    setProfile((prev) => ({
      ...prev,
      homeAirport: airport,
      email: emailNorm,
      // Mark onboarding complete so RequireProfile stops nagging if the user
      // bails before verifying OTP and later returns via /login.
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

    // Fire-and-forget: tell the server about the signup attempt. Same anonymous
    // endpoint the original welcome flow used.
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailNorm, sport: sportMode, homeAirport: airport }),
    }).catch(() => {});

    // Trigger OTP send. If invite-check or Supabase rejects, stay on the form
    // so the user can fix their email; otherwise advance to step 2.
    setOtpError("");
    const sent = await sendOtpFor(emailNorm);
    setSubmitting(false);
    if (sent) setStep("otp");
  }

  async function onOtpSubmit(e: FormEvent) {
    e.preventDefault();
    setOtpError("");
    setVerifying(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), token: otp }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOtpError(body.error ?? "Verification failed. Try a fresh code.");
        return;
      }
      // Mirror LoginClient: write the session into the browser client's own
      // storage so getSession() returns the user on the next page mount, but
      // cap the opportunistic refresh round-trip at 2s so the button can't hang.
      if (body.access_token && body.refresh_token) {
        const supabase = createBrowserSupabaseClient();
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
      window.location.replace("/");
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setVerifying(false);
    }
  }

  // While authLoading or while redirecting authed users, render nothing to
  // avoid flashing the onboarding form to someone who already has an account.
  if (authLoading || user) return null;

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
      <div className="w-full max-w-md">
        {step === "form" ? (
          <>
            <div className="mb-8 text-center">
              <div className="text-4xl mb-3">🪁</div>
              <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
                Create your account
              </h1>
              <p className="text-sm text-on-surface-variant/80">
                We use this to show the best wind for your money — personalized to your home city, sport, and budget.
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
                  className="w-full px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
                />
                {errors.email ? (
                  <p className="mt-1 text-xs text-red-400">{errors.email}</p>
                ) : (
                  <p className="mt-1 text-xs text-on-surface-variant/60">
                    We&apos;ll send a 6-digit code to verify. No password needed.
                  </p>
                )}
              </div>

              {otpError && (
                <p className="text-sm text-red-400 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base">error</span>
                  {otpError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full px-6 py-3 rounded-xl bg-primary text-on-primary font-semibold transition hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submitting ? "Sending code…" : "Continue →"}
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
          </>
        ) : (
          <>
            <div className="glass-card rounded-2xl p-8">
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-4">
                <span className="material-symbols-outlined text-primary">mail</span>
              </div>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Verify your email
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                Sent a 6-digit code to{" "}
                <span className="text-on-surface font-medium">{email.trim().toLowerCase()}</span>.
              </p>

              <form onSubmit={onOtpSubmit} className="space-y-4">
                <div>
                  <label htmlFor="welcome-otp" className="block text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-2">
                    6-digit code
                  </label>
                  <input
                    id="welcome-otp"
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

                {otpError && (
                  <p className="text-sm text-red-400 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-base">error</span>
                    {otpError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={verifying || otp.length < 6}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {verifying ? "Verifying…" : "Finish sign-up →"}
                </button>
              </form>

              <div className="mt-3 space-y-1">
                <button
                  onClick={async () => { setOtpError(""); await sendOtpFor(email.trim().toLowerCase()); }}
                  disabled={cooldown > 0}
                  className="w-full border border-outline-variant/30 text-on-surface-variant font-medium rounded-full py-3 transition-opacity hover:opacity-80 disabled:opacity-40 text-sm"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
                <button
                  onClick={() => { setStep("form"); setOtp(""); setOtpError(""); }}
                  className="w-full text-xs text-on-surface-variant/50 hover:text-on-surface-variant py-2 transition-colors"
                >
                  ← Edit my details
                </button>
              </div>
            </div>

            <p className="text-center text-xs text-on-surface-variant/50 mt-6">
              By signing up you agree to our{" "}
              <Link href="/terms" className="underline hover:text-on-surface-variant transition-colors">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="underline hover:text-on-surface-variant transition-colors">
                Privacy Policy
              </Link>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
