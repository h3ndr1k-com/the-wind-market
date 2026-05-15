#!/usr/bin/env node
/**
 * Build the favicon, apple-touch-icon, and OG image from the Material
 * Symbols "waves" glyph that already appears next to the wordmark in
 * top-nav.tsx. One source SVG → all three Next.js auto-wired files.
 *
 * Next.js 16 auto-discovers:
 *   src/app/icon.png            — any size, browser picks
 *   src/app/apple-icon.png      — 180x180 for iOS home screen
 *   src/app/opengraph-image.png — 1200x630 link preview
 *
 * Run from kite-app/:
 *   node scripts/build_favicon.mjs
 */

import sharp from "sharp";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const appDir = resolve(repo, "src/app");

// Brand primary (Apple-style dark-mode blue). Matches --color-primary
// in src/app/globals.css.
const BRAND_PRIMARY = "#2997ff";

// Material Symbols "waves" path data (filled, 24px viewBox).
// Copied from fonts.google.com/icons (search: waves, style: outlined).
const WAVES_PATH =
  "M40-160v-112q40-1 73.5-15.5T188-322q40 16 78 23.5t78 7.5q41 0 77.5-7.5T498-322q42 21 78 27.5t79 6.5q40 0 76-6t79-28q39 21 73.5 35t76.5 15v112q-44-1-83.5-13.5T800-208q-38 17-78 27t-82 10q-42 0-82-10t-78-27q-37 17-77.5 27T320-171q-42 0-82-9.5T160-208q-38 18-77.5 30.5T40-160Zm0-200v-110q42-13 76.5-29t81.5-32q41 16 77 27.5t82 11.5q44 0 81-12t76-27q39 15 76 27t81 12q44 0 81-11t77-28q47 16 81 32t75 29v110q-41-9-79-22.5T796-413q-37 17-77.5 26T639-378q-42 0-82-9t-77-26q-38 17-78 26.5T320-377q-43 0-83-10t-77-26q-38 17-76.5 30T40-360Zm0-200v-110q41-12 75.5-28t81.5-32q41 17 77.5 28t81.5 11q44 0 81-12t76-27q39 15 76 27t81 12q44 0 81-11t77-28q44 15 79 30.5T960-672v110q-43-13-79.5-30T800-622q-38 17-77.5 27T639-585q-42 0-82-9t-77-26q-38 17-78 26.5T320-577q-43 0-83-10t-77-26q-38 17-76.5 30T40-560Z";

function svgForIcon({ size, bg, padding }) {
  // viewBox 0 -960 960 960 is Material Symbols' standard. We center the path
  // in a square `size` canvas. Padding lets us tighten or breathe.
  // bg = null → transparent. Otherwise solid hex fill.
  const pad = Math.round(size * padding);
  const inner = size - pad * 2;
  const bgRect = bg
    ? `<rect width="${size}" height="${size}" rx="${Math.round(size * 0.18)}" fill="${bg}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bgRect}<g transform="translate(${pad}, ${pad}) scale(${inner / 960})"><g transform="translate(0, 960)"><path d="${WAVES_PATH}" fill="${BRAND_PRIMARY}"/></g></g></svg>`;
}

function svgForOgImage() {
  // 1200x630 with the waves glyph at left, "The Wind Market" wordmark
  // centered. Brand-primary on dark navy background to match the app's
  // hero section.
  const bg = "#0a1224";
  const wordmark = "#f5f5f7";
  const accent = BRAND_PRIMARY;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="${bg}"/>
    <!-- Atmospheric wash -->
    <defs>
      <radialGradient id="wash" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.18"/>
        <stop offset="60%" stop-color="${accent}" stop-opacity="0.05"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#wash)"/>
    <!-- Waves glyph (left-anchored) -->
    <g transform="translate(180, 240) scale(0.15)"><g transform="translate(0, 960)"><path d="${WAVES_PATH}" fill="${accent}"/></g></g>
    <!-- Wordmark -->
    <text x="380" y="335" font-family="Inter, system-ui, sans-serif" font-size="84" font-weight="800" fill="${wordmark}" letter-spacing="-2">The Wind</text>
    <text x="380" y="430" font-family="Inter, system-ui, sans-serif" font-size="84" font-weight="800" fill="${accent}" font-style="italic" letter-spacing="-2">Market</text>
    <!-- Tagline -->
    <text x="380" y="500" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="500" fill="${wordmark}" opacity="0.7">Find the best wind for your money.</text>
  </svg>`;
}

async function build() {
  mkdirSync(appDir, { recursive: true });

  // icon.png — 512x512, transparent background. Browser scales down.
  const iconSvg = svgForIcon({ size: 512, bg: null, padding: 0.08 });
  await sharp(Buffer.from(iconSvg)).png().toFile(resolve(appDir, "icon.png"));
  console.log("✓ icon.png (512x512, transparent)");

  // apple-icon.png — 180x180, must have solid background per Apple's
  // guidelines (transparent renders as black on the home screen).
  const appleSvg = svgForIcon({ size: 180, bg: "#0a1224", padding: 0.12 });
  await sharp(Buffer.from(appleSvg))
    .png()
    .toFile(resolve(appDir, "apple-icon.png"));
  console.log("✓ apple-icon.png (180x180, dark navy bg)");

  // opengraph-image.png — 1200x630 with wordmark + tagline
  const ogSvg = svgForOgImage();
  await sharp(Buffer.from(ogSvg))
    .png()
    .toFile(resolve(appDir, "opengraph-image.png"));
  console.log("✓ opengraph-image.png (1200x630, branded)");

  console.log("\nDone. Drop in src/app/, Next.js 16 auto-wires.");
  console.log(
    "Note: the existing favicon.ico in src/app/ may need to be deleted",
  );
  console.log("for icon.png to take effect (Next reads icon.* OR favicon.ico).");
}

build().catch((e) => {
  console.error("Build failed:", e);
  process.exit(1);
});
