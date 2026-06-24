import type { MetadataRoute } from "next";
import { KITE_SPOTS, KITE_LOCATIONS } from "@/lib/spots-data";
import { buildDestinations } from "@/lib/destinations";
import { getAllGuides } from "@/lib/guides";

const BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://thewindmarket.com"
).replace(/\/+$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${BASE_URL}/deals`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${BASE_URL}/spots`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE_URL}/guides`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE_URL}/community`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE_URL}/welcome`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE_URL}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE_URL}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE_URL}/safety`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE_URL}/support`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const spotRoutes: MetadataRoute.Sitemap = KITE_SPOTS.map((spot) => ({
    url: `${BASE_URL}/spots/${spot.id}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  const locationRoutes: MetadataRoute.Sitemap = KITE_LOCATIONS.map((location) => ({
    url: `${BASE_URL}/locations/${location.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.65,
  }));

  const destinationRoutes: MetadataRoute.Sitemap = buildDestinations().map((dest) => ({
    url: `${BASE_URL}/destinations/${dest.id}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.65,
  }));

  const guideRoutes: MetadataRoute.Sitemap = getAllGuides().map((g) => ({
    url: `${BASE_URL}/guides/${g.slug}`,
    lastModified: new Date(g.frontmatter.updatedAt ?? g.frontmatter.publishedAt ?? now),
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  return [
    ...staticRoutes,
    ...spotRoutes,
    ...locationRoutes,
    ...destinationRoutes,
    ...guideRoutes,
  ];
}
