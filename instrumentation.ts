// Next.js calls this once on server startup. We delegate to the appropriate
// Sentry config depending on which runtime is booting.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Catches errors thrown from React Server Components (RSC) — Sentry exports
// this as `captureRequestError`, but Next.js looks for the hook name
// `onRequestError`, so re-export with the expected name.
export { captureRequestError as onRequestError } from "@sentry/nextjs";
