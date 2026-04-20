import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "upload.wikimedia.org",
      },
    ],
  },
};

// Sentry wrapping is a no-op when SENTRY_DSN / SENTRY_AUTH_TOKEN aren't set,
// so dev + CI builds keep working without any account configured.
export default withSentryConfig(nextConfig, {
  // Suppress the upload-step spam when no auth token is configured.
  silent: !process.env.SENTRY_AUTH_TOKEN,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Tree-shake Sentry SDK when DSN is absent (smaller bundle in local dev).
  disableLogger: true,
  // Tunnel client-side events through our own route to dodge ad-blockers.
  // Off for now — enable after the first deploy if you see blocked events.
  // tunnelRoute: "/monitoring",
});
