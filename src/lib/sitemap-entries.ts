import { BLOG_CATEGORIES } from "./blog-categories";
import type { MetadataRoute } from "next";

export interface SitemapSpot {
  id: string;
}

export interface SitemapLocation {
  slug: string;
}

export interface SitemapArticle {
  slug: string;
  lastModified?: string | Date;
}

function lastModified(value: string | Date | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

export function buildSitemapEntries(input: {
  siteUrl: string;
  now?: Date;
  spots: SitemapSpot[];
  locations: SitemapLocation[];
  guides: SitemapArticle[];
  posts: SitemapArticle[];
}): MetadataRoute.Sitemap {
  const now = input.now ?? new Date();
  const site = input.siteUrl.replace(/\/+$/, "");

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${site}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${site}/deals`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${site}/spots`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${site}/blog`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${site}/community`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    // /welcome is an auth onboarding page (noindex) — keep it out of the sitemap.
    { url: `${site}/safety`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${site}/support`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const spotRoutes: MetadataRoute.Sitemap = input.spots.map((spot) => ({
    url: `${site}/spots/${spot.id}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  // Callers should omit near-duplicate location slugs (sole spot id === slug)
  // before passing `locations` — those pages canonicalize to /spots/{slug}.
  const locationRoutes: MetadataRoute.Sitemap = input.locations.map((location) => ({
    url: `${site}/locations/${location.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  const guideRoutes: MetadataRoute.Sitemap = input.guides.map((g) => ({
    url: `${site}/guides/${g.slug}`,
    lastModified: lastModified(g.lastModified, now),
    changeFrequency: "monthly" as const,
    priority: 0.8,
  }));

  const blogRoutes: MetadataRoute.Sitemap = input.posts.map((p) => ({
    url: `${site}/blog/${p.slug}`,
    lastModified: lastModified(p.lastModified, now),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  const blogCategoryRoutes: MetadataRoute.Sitemap = BLOG_CATEGORIES.map((c) => ({
    url: `${site}/blog/category/${c.slug}`,
    lastModified: now,
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));

  const guidesIndexRoute: MetadataRoute.Sitemap = [
    { url: `${site}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
  ];

  return [
    ...staticRoutes,
    ...guidesIndexRoute,
    ...spotRoutes,
    ...locationRoutes,
    ...guideRoutes,
    ...blogRoutes,
    ...blogCategoryRoutes,
  ];
}
