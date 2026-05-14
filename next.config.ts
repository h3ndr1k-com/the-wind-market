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
      {
        protocol: "https",
        hostname: "i.ytimg.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
};

// Sentry wraps the build to upload source maps when SENTRY_AUTH_TOKEN is set.
// When the token is missing (no Sentry project yet), the wrapper is a no-op
// for source maps but still injects the runtime SDK. So unwired = no errors,
// wired = full prod-ready setup.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  // Upload source maps when SENTRY_AUTH_TOKEN is set; delete them from the
  // shipped bundle so they're not publicly served.
  sourcemaps: { disable: false, deleteSourcemapsAfterUpload: true },
  // Disable build-wrapper telemetry.
  telemetry: false,
});
