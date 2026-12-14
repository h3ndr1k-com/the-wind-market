#!/usr/bin/env node
/**
 * Writes src/lib/spot-image-credits.json: author and licence for every
 * Wikimedia Commons photo a spot can show. Re-run after changing spot images.
 *
 *   node scripts/fetch-image-credits.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";

const sources = ["src/lib/spot-images.ts", "src/lib/spot-images.generated.json"];
const urls = [
  ...new Set(sources.flatMap((f) => readFileSync(f, "utf8").match(/https:\/\/upload\.wikimedia\.org\/[^"]+/g) ?? [])),
].sort();

/** Commons file name from an original or thumbnail upload URL. */
const fileName = (url) => {
  const parts = new URL(url).pathname.split("/");
  const name = parts.includes("thumb") ? parts.at(-2) : parts.at(-1);
  return decodeURIComponent(name).replace(/_/g, " ");
};

/** Authors whose Commons field is a paragraph of terms rather than a name. */
const AUTHOR_OVERRIDES = {
  "File:Dunes Beach Sidi Rabat Morocco Oct25 A7CR 08094.jpg": "Timothy A. Gonsalves",
  "File:Harbor at Skerries, Ireland.JPG": "Joyous!, improved by Ww2censor",
};

const plain = (html = "") =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const credits = {};
const missing = [];
for (let i = 0; i < urls.length; i += 40) {
  const batch = urls.slice(i, i + 40);
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    prop: "imageinfo",
    iiprop: "url|user|extmetadata",
    titles: batch.map((u) => `File:${fileName(u)}`).join("|"),
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "User-Agent": "wind-market-dev/1.0" },
  });
  if (!res.ok) throw new Error(`Commons API ${res.status}`);
  const { query } = await res.json();
  const renamed = new Map((query.normalized ?? []).map((n) => [n.from, n.to]));
  const pages = new Map(Object.values(query.pages).map((p) => [p.title, p]));
  for (const url of batch) {
    const title = `File:${fileName(url)}`;
    const info = pages.get(renamed.get(title) ?? title)?.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    // Some old uploads name no author; credit the uploader and say so.
    const author =
      AUTHOR_OVERRIDES[title] ??
      (plain(meta.Artist?.value).replace(/^No machine-readable author provided\. (.+?) assumed.*$/, "$1") ||
        (info?.user ? `Uploaded by ${info.user}` : ""));
    const license = plain(meta.LicenseShortName?.value);
    if (!info || !author || !license) {
      missing.push({ url, found: Boolean(info), author, license });
      continue;
    }
    credits[url] = {
      author,
      license,
      ...(meta.LicenseUrl?.value ? { licenseUrl: meta.LicenseUrl.value } : {}),
      source: info.descriptionurl,
    };
  }
}

writeFileSync("src/lib/spot-image-credits.json", `${JSON.stringify(credits, null, 2)}\n`);
console.log(`${Object.keys(credits).length}/${urls.length} credited`);
if (missing.length) console.log(JSON.stringify(missing, null, 1));
