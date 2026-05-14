// Sentry server-side init for Node.js runtime (API routes + RSC).
// Server-only env var: SENTRY_DSN (NOT NEXT_PUBLIC_*). Falls back to the public
// DSN so dev only needs one var.
import * as Sentry from "@sentry/nextjs";

const DSN = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;

if (DSN) {
  Sentry.init({
    dsn: DSN,
    sampleRate: 1.0,
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    environment: process.env.VERCEL_ENV ?? "development",
  });
}
