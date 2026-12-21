import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import createMDX from "@next/mdx";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { DOCUMENT_REDIRECTS } from "./src/lib/canonical-redirects";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

// Material Symbols guard. Whenever webpack finishes a compile in dev, fire
// the icon-subset autofix script in the background. If a developer added a
// `<span class="material-symbols-outlined">new_icon</span>` mid-session, the
// script rewrites src/app/document-layout.tsx with the icon appended to the Google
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
  // This repo's AGENTS.md is Cursor Cloud / maintainer docs. Next 16.3 would
  // otherwise rewrite it on every `next dev` with a generic agent-rules block.
  agentRules: false,
  // Playwright and some local clients hit 127.0.0.1 while `next dev` binds
  // localhost. Next 16.3 blocks those "cross-origin" /_next/webpack-hmr and
  // chunk requests unless listed — hydration never runs and E2E sees a blank
  // page (or "Application error: a client-side exception").
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  experimental: {
    globalNotFound: true,
    // Default staleTimes.dynamic is 0 — every back/forward nav to a dynamic
    // route (e.g. /deals, which is searchParams-driven) remounts the page
    // and re-runs its full fetch chain from scratch. 30s lets the client
    // router cache reuse the page when a user taps into a spot and back.
    staleTimes: { dynamic: 30 },
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [
      // Beta password gate replaced by magic-link auth in v3.0 — send saved
      // bookmarks to the login page.
      { source: "/gate", destination: "/login", permanent: true },
      ...DOCUMENT_REDIRECTS,
      // Production Vercel currently 307s apex → www at the domain layer.
      // This 301 is the app-level backup so sitemap/canonical/OG stay on www
      // if a request still reaches Next. Prefer 301 in the Vercel domain
      // settings too (Hendrik) so crawlers never see a Temporary redirect.
      {
        source: "/",
        has: [{ type: "host", value: "thewindmarket.com" }],
        destination: "https://www.thewindmarket.com/",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "thewindmarket.com" }],
        destination: "https://www.thewindmarket.com/:path*",
        permanent: true,
      },
    ];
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
  // build warning. Present so Next 16 does not warn about a webpack config
  // without a turbopack config. Production CI uses `next build --webpack`
  // (same as `next dev --webpack`): Turbopack's next/font/google fetcher
  // 404s on stale Inter v20 gstatic URLs and then fails to resolve
  // `@vercel/turbopack-next/internal/font/google/font`. The webpack callback
  // below only attaches the dev-only icon-autofix plugin.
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
