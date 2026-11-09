import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSitemapEntries } from "./sitemap-entries";
import { SITE_URL } from "./site-url";
import { KITE_SPOTS } from "./spots-data";

describe("buildSitemapEntries completeness", () => {
  it("includes /blog, every blog article, and /spots plus each spot id", () => {
    const blogDir = join(process.cwd(), "src/content/blog");
    const postSlugs = readdirSync(blogDir)
      .filter((f) => f.endsWith(".mdx"))
      .map((f) => f.replace(/\.mdx$/, ""));

    const entries = buildSitemapEntries({
      siteUrl: SITE_URL,
      now: new Date("2026-09-23T00:00:00Z"),
      spots: KITE_SPOTS.map((s) => ({ id: s.id })),
      locations: [],
      guides: [],
      posts: postSlugs.map((slug) => ({ slug })),
    });
    const urls = new Set(entries.map((e) => e.url));

    expect(urls.has(`${SITE_URL}/blog`)).toBe(true);
    expect(urls.has(`${SITE_URL}/spots`)).toBe(true);
    expect(urls.has(`${SITE_URL}/welcome`)).toBe(false);
    expect(postSlugs.length).toBeGreaterThan(0);
    for (const slug of postSlugs) {
      expect(urls.has(`${SITE_URL}/blog/${slug}`)).toBe(true);
    }
    expect(KITE_SPOTS.length).toBeGreaterThan(0);
    for (const spot of KITE_SPOTS) {
      expect(urls.has(`${SITE_URL}/spots/${spot.id}`)).toBe(true);
    }
  });
});
