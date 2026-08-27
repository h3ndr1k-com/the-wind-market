import type { MetadataRoute } from "next";
import { KITE_SPOTS, KITE_LOCATIONS } from "@/lib/spots-data";
import { getAllGuides } from "@/lib/guides";
import { SITE_URL } from "@/lib/site-url";

function lastModified(value: string | Date | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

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
      { url: `${SITE_URL}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    ];
  }
}

function buildSitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${SITE_URL}/deals`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/community`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/welcome`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/safety`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/support`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const spotRoutes: MetadataRoute.Sitemap = KITE_SPOTS.map((spot) => ({
    url: `${SITE_URL}/spots/${spot.id}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  const locationRoutes: MetadataRoute.Sitemap = KITE_LOCATIONS.map((location) => ({
    url: `${SITE_URL}/locations/${location.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  let guideRoutes: MetadataRoute.Sitemap = [];
  try {
    guideRoutes = getAllGuides().map((g) => ({
      url: `${SITE_URL}/guides/${g.slug}`,
      lastModified: lastModified(g.frontmatter.updatedAt ?? g.frontmatter.publishedAt, now),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    }));
  } catch {
    // A bad MDX import must not 500 the whole sitemap.
  }

  const guidesIndexRoute: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
  ];

  return [...staticRoutes, ...guidesIndexRoute, ...spotRoutes, ...locationRoutes, ...guideRoutes];
}
