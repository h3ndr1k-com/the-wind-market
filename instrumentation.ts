// Next.js instrumentation hook — runs on server startup per runtime.
// Routes Sentry init to the right config based on which environment
// Node.js or Edge runtime is starting.

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Required export for @sentry/nextjs to capture nested React errors.
export { captureRequestError as onRequestError } from "@sentry/nextjs";
