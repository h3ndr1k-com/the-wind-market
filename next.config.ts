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

// Sentry build wrapper: only engage when SENTRY_AUTH_TOKEN is present. Without
// the token we can't upload source maps or create releases anyway, and the
// wrapper would just spam build logs with "no auth token" warnings on every
// deploy. The runtime SDK (sentry.{client,server,edge}.config.ts) still runs
// either way — it no-ops when DSN is empty. So unwired = silent no-op,
// auth-token-set = full prod-ready setup.
const sentryEnabled = !!process.env.SENTRY_AUTH_TOKEN;

export default sentryEnabled
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: !process.env.CI,
      sourcemaps: { disable: false, deleteSourcemapsAfterUpload: true },
      telemetry: false,
    })
  : nextConfig;
