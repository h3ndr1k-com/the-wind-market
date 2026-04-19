// Client-side Sentry init. Runs in the browser.
// DSN comes from NEXT_PUBLIC_SENTRY_DSN — set per-environment in Vercel.
// When DSN is empty (local dev without setup) this is a safe no-op.
import * as Sentry from "@sentry/nextjs";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? "development",
    // 10% sample in prod — raise/lower to taste after first week of data.
    tracesSampleRate: process.env.NEXT_PUBLIC_VERCEL_ENV === "production" ? 0.1 : 1.0,
    // Record full sessions only when something breaks.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
    // Keep PII out of error reports — the app barely collects any but be defensive.
    sendDefaultPii: false,
  });
}
