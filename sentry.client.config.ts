// Sentry client-side init. Only activates when NEXT_PUBLIC_SENTRY_DSN is set,
// so dev/preview builds without the env var are silent no-ops.
import * as Sentry from "@sentry/nextjs";

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (DSN) {
  Sentry.init({
    dsn: DSN,
    // Errors: capture everything. We're not high-volume yet.
    sampleRate: 1.0,
    // Traces: 10% in prod, 100% in dev. Performance data adds up fast.
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    // Session replays disabled — they're privacy-sensitive and we don't need
    // them at beta scale. Flip to 0.1 if a hard-to-repro bug shows up.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? "development",
  });
}
