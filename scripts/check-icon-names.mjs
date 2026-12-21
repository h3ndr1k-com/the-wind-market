#!/usr/bin/env node
/**
 * Material Symbols icon-subset checker.
 *
 * Why this exists:
 *   Material Symbols icons render via CSS font ligatures — the text inside
 *   a .material-symbols-outlined span is matched against a glyph in the
 *   loaded font. We load only a subset of the full font via the
 *   `icon_names=...` URL parameter on the Google Fonts <link> in
 *   src/app/document-layout.tsx, for bandwidth. ANY icon name used in the code
 *   that ISN'T in that subset will render as raw uppercase text on the
 *   page (e.g. "DIRECTIONS_BOAT"). Tedious to spot manually and a
 *   classic invisible regression every time someone adds an icon.
 *
 * What it does:
 *   - Walks src/ and finds every <span className="material-symbols-outlined...">
 *     usage, both direct ("expand_more") and inside JSX expressions
 *     (ternaries that return an icon name based on a runtime value).
 *   - Reads the icon_names list from src/app/document-layout.tsx.
 *   - Diffs the two. Exits 1 if anything is missing.
 *
 * Modes:
 *   node scripts/check-icon-names.mjs           — exit 1 if anything is missing
 *   node scripts/check-icon-names.mjs --fix     — auto-update the URL with the union
 *
 * Wired into `npm run check:icons` and `npm run prebuild` (see package.json).
 *
 * False-positive policy:
 *   For direct text content (Pattern 1), every match is treated as an icon —
 *   the JSX <span>text</span> shape is unambiguous.
 *   For expression content (Pattern 2: ternaries), we only flag string
 *   literals that LOOK like Material Symbols names (snake_case with at least
 *   one underscore). This filters out condition operands like "ferry" or
 *   "shuttle" while still catching "directions_boat" and "expand_less".
 *   Single-word icons (e.g. "flight") used inside ternaries are NOT caught
 *   here — but they're almost always also used as direct content elsewhere,
 *   and they render visibly if missing, so the trade-off is fine.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const SRC = resolve(ROOT, "src");
const LAYOUT = resolve(ROOT, "src/app/document-layout.tsx");

const FIX = process.argv.includes("--fix");

// ─── 1. Walk src/ ───────────────────────────────────────────────────────────

function walkTsx(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      files.push(...walkTsx(path));
    } else if (name.endsWith(".tsx") || name.endsWith(".ts")) {
      files.push(path);
    }
  }
  return files;
}

// ─── 2. Extract icons from a file ──────────────────────────────────────────

// Direct text content:
//   <span className="material-symbols-outlined ...">icon_name</span>
const DIRECT_PATTERN =
  /className=["'][^"']*material-symbols-outlined[^"']*["'][^>]*>\s*([a-z][a-z0-9_]*)\s*</g;

// Expression content:
//   <span className="material-symbols-outlined ...">{cond ? "icon_a" : "icon_b"}</span>
// We capture everything between the opening `>` and the closing `<` if it
// contains `{...}`, then pull string literals out of the inner expression.
const EXPR_PATTERN =
  /className=["'][^"']*material-symbols-outlined[^"']*["'][^>]*>\s*\{([\s\S]*?)\}\s*</g;

const STRING_LITERAL = /["']([a-z][a-z0-9_]*)["']/g;

// Data-array pattern: catches icons stored in object literals and passed
// as a variable to the span, e.g.:
//   { icon: "local_offer" }  or  icon: 'arrow_back'
const DATA_ICON_PATTERN = /\bicon:\s*["']([a-z][a-z0-9_]*)["']/g;

function extractIcons(content) {
  const icons = new Set();

  for (const m of content.matchAll(DIRECT_PATTERN)) {
    icons.add(m[1]);
  }

  for (const m of content.matchAll(EXPR_PATTERN)) {
    for (const lit of m[1].matchAll(STRING_LITERAL)) {
      const candidate = lit[1];
      // Filter to snake_case names (almost always icons). Single-word
      // strings in ternaries are usually condition operands ("ferry",
      // "boat", "shuttle"); we let those slip through and rely on direct
      // usage elsewhere + visible failure mode to catch them.
      if (candidate.includes("_")) icons.add(candidate);
    }
  }

  // Catch icons defined in data arrays / config objects.
  for (const m of content.matchAll(DATA_ICON_PATTERN)) {
    icons.add(m[1]);
  }

  return icons;
}

// ─── 3. Read subset from layout.tsx ─────────────────────────────────────────

function readSubset() {
  const content = readFileSync(LAYOUT, "utf-8");
  const m = content.match(/icon_names=([a-z0-9_,]+)/);
  if (!m) {
    console.error("✖ Could not find icon_names=... in src/app/document-layout.tsx");
    process.exit(2);
  }
  return { content, subset: new Set(m[1].split(",")) };
}

// ─── 4. Run ────────────────────────────────────────────────────────────────

const used = new Set();
const usedBy = new Map(); // icon -> Set<file>
for (const file of walkTsx(SRC)) {
  const icons = extractIcons(readFileSync(file, "utf-8"));
  for (const icon of icons) {
    used.add(icon);
    if (!usedBy.has(icon)) usedBy.set(icon, new Set());
    usedBy.get(icon).add(relative(ROOT, file));
  }
}

const { content: layoutContent, subset } = readSubset();
const missing = [...used].filter((i) => !subset.has(i)).sort();
const unused = [...subset].filter((i) => !used.has(i)).sort();

// ─── 5. Report ──────────────────────────────────────────────────────────────

if (missing.length === 0) {
  console.log(
    `✓ All ${used.size} icons used in src/ are loaded (${subset.size} in font subset).`,
  );
  if (unused.length > 0) {
    console.log(
      `  Note: ${unused.length} icon${unused.length === 1 ? "" : "s"} in the subset ${unused.length === 1 ? "is" : "are"} not used: ${unused.slice(0, 8).join(", ")}${unused.length > 8 ? "…" : ""}`,
    );
  }
  process.exit(0);
}

console.error(
  `\n✖ ${missing.length} icon${missing.length === 1 ? "" : "s"} used in src/ but missing from font subset:\n`,
);
for (const icon of missing) {
  const files = [...(usedBy.get(icon) ?? [])].slice(0, 3);
  console.error(`   ${icon}`);
  for (const f of files) console.error(`     · ${f}`);
}

if (FIX) {
  const newSubset = [...new Set([...subset, ...missing])].sort();
  const newContent = layoutContent.replace(
    /icon_names=([a-z0-9_,]+)/,
    `icon_names=${newSubset.join(",")}`,
  );
  writeFileSync(LAYOUT, newContent);
  console.error(
    `\n✓ Auto-fixed: added ${missing.length} icon${missing.length === 1 ? "" : "s"} to src/app/document-layout.tsx.`,
  );
  console.error(`  Subset now has ${newSubset.length} icons.`);
  process.exit(0);
}

console.error(`\nRun  npm run fix:icons  to add them automatically.`);
process.exit(1);
