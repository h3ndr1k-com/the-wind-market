import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import createMDX from "@next/mdx";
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
  pageExtensions: ["ts", "tsx", "mdx"],
  experimental: {
    // Tree-shake date-fns to only the imported functions (format, parseISO,
    // addDays, etc.) instead of bundling the full library per entry point.
    optimizePackageImports: ["date-fns"],
  },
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
  // `root` pins the workspace to this app dir. Without it Next infers the
  // root from the nearest lockfile and, with a stray package-lock.json in the
  // home directory above, wrongly picked /Users/h3ndr1k — a non-deterministic
  // build warning. The empty-but-present config also silences Next 16's
  // "webpack config but no turbopack config" error; the webpack callback below
  // only attaches the dev-only icon-autofix plugin and is a no-op under Turbopack.
  turbopack: { root: __dirname },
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
const withMDX = createMDX({ extension: /\.mdx?$/ });

const sentryEnabled = !!process.env.SENTRY_AUTH_TOKEN;

const mdxConfig = withMDX(nextConfig);

export default sentryEnabled
  ? withSentryConfig(mdxConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: !process.env.CI,
      sourcemaps: { disable: false, deleteSourcemapsAfterUpload: true },
      telemetry: false,
    })
  : mdxConfig;
