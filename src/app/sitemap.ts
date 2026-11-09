import type { MetadataRoute } from "next";
import { KITE_SPOTS, KITE_LOCATIONS } from "@/lib/spots-data";
import { getAllGuides } from "@/lib/guides";
import { getAllPosts } from "@/lib/blog";
import { isLocationNearDuplicateOfSpot } from "@/lib/locations-data-helpers";
import { SITE_URL } from "@/lib/site-url";
import { buildSitemapEntries } from "@/lib/sitemap-entries";

export default function sitemap(): MetadataRoute.Sitemap {
  try {
    return buildSitemap();
  } catch {
    // Apex and www must both succeed. A bad MDX/data import must not 500
    // sitemap.xml — serve the public discovery URLs instead.
    const now = new Date();
    return [
      { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
      { url: `${SITE_URL}/deals`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
      { url: `${SITE_URL}/spots`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
      { url: `${SITE_URL}/blog`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
      { url: `${SITE_URL}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    ];
  }
}

function buildSitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  let guides: { slug: string; lastModified?: string }[] = [];
  try {
    guides = getAllGuides().map((g) => ({
      slug: g.slug,
      lastModified: g.frontmatter.updatedAt ?? g.frontmatter.publishedAt,
    }));
  } catch {
    // A bad MDX import must not 500 the whole sitemap.
  }

  let posts: { slug: string; lastModified?: string }[] = [];
  try {
    posts = getAllPosts().map((p) => ({
      slug: p.slug,
      lastModified: p.frontmatter.updatedAt ?? p.frontmatter.publishedAt,
    }));
  } catch {
    // Same: a bad blog MDX file must not 500 sitemap.xml.
  }

  return buildSitemapEntries({
    siteUrl: SITE_URL,
    now,
    spots: KITE_SPOTS.map((s) => ({ id: s.id })),
    // Drop single-spot hubs that share the spot id — they canonicalize to /spots/{slug}.
    locations: KITE_LOCATIONS.filter((l) => !isLocationNearDuplicateOfSpot(l.slug)).map(
      (l) => ({ slug: l.slug }),
    ),
    guides,
    posts,
  });
}
