"use client";

import { useState } from "react";
import Link from "next/link";

export function ResetPasswordClient() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        // Deliberately generic — never confirm or deny that an email exists.
        setFormError("Something went wrong. Try again in a moment.");
        return;
      }
      setSent(true);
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
          {sent ? (
            <>
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-4">
                <span className="material-symbols-outlined text-primary">mail</span>
              </div>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
                Check your email
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                If an account exists for{" "}
                <span className="text-on-surface font-medium">{email}</span>, we just sent a link to reset your password.
                It expires in one hour.
              </p>
              <Link
                href="/login"
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
              >
                <span className="material-symbols-outlined text-base">arrow_back</span>
                Back to sign in
              </Link>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold font-headline text-on-surface mb-1">
                Reset your password
              </h1>
              <p className="text-sm text-on-surface-variant mb-6">
                Enter the email on your account. We&apos;ll send a link to set a new password.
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
                    autoComplete="email"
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
                  disabled={loading || !email}
                  className="w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                >
                  {loading ? "Sending…" : "Send reset link →"}
                </button>
              </form>

              <div className="mt-6 pt-6 border-t border-outline-variant/15 text-center">
                <Link
                  href="/login"
                  className="text-xs text-on-surface-variant/70 hover:text-primary transition-colors"
                >
                  ← Back to sign in
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
