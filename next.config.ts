import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

// Material Symbols guard. Whenever webpack finishes a compile in dev, fire
// the icon-subset autofix script in the background. If a developer added a
// `<span class="material-symbols-outlined">new_icon</span>` mid-session, the
// script rewrites src/app/layout.tsx with the icon appended to the Google
// Fonts URL; HMR then reloads the font and the glyph renders. Idempotent —
// re-running with nothing missing is a no-op — and the `running` guard
// prevents overlapping invocations. No new deps.
function iconAutofixPlugin() {
  let running = false;
  return {
    apply(compiler: { hooks: { done: { tap: (name: string, fn: () => void) => void } } }) {
      compiler.hooks.done.tap("MaterialSymbolsAutofix", () => {
        if (running) return;
        running = true;
        const proc = spawn(
          process.execPath,
          [resolve(__dirname, "scripts/check-icon-names.mjs"), "--fix"],
          { stdio: ["ignore", "pipe", "pipe"], cwd: __dirname },
        );
        proc.on("close", () => {
          running = false;
        });
      });
    },
  };
}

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
  // Empty Turbopack config silences Next 16's "you have a webpack config but
  // no turbopack config" error during prod builds. We intentionally keep the
  // webpack callback below — it only attaches the icon-autofix plugin in dev
  // (gated by `dev && !isServer`) and is a no-op for the prod Turbopack build.
  turbopack: {},
  webpack(config, { dev, isServer }) {
    if (dev && !isServer) {
      config.plugins = config.plugins ?? [];
      config.plugins.push(iconAutofixPlugin());
    }
    return config;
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
