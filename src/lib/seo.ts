import type { KiteSpot, KiteLocation } from "@/types";
import type { JsonLdNode } from "@/components/seo/json-ld";

// Strip any trailing slash so concatenated paths never produce "//spots/..".
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://thewindmarket.com"
).replace(/\/+$/, "");

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// Organization + WebSite go in the root layout. WebSite carries a
// SearchAction so Google can render a sitelinks search box, and gives answer
// engines a stable entity for "The Wind Market" with a canonical search URL.
export function organizationSchema(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "The Wind Market",
    url: SITE_URL,
    logo: `${SITE_URL}/icon.png`,
    description:
      "Wind-first travel planning for kite surfers, wing foilers, and windsurfers — find the best wind for your money, then book it.",
  };
}

export function websiteSchema(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: "The Wind Market",
    url: SITE_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/spots?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

function breadcrumb(items: { name: string; path: string }[]): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${SITE_URL}${it.path}`,
    })),
  };
}

function bestMonthsText(months: number[]): string | undefined {
  if (!months?.length) return undefined;
  const names = months.map((m) => MONTHS[m - 1]).filter(Boolean);
  return names.length ? `Best wind season: ${names.join(", ")}.` : undefined;
}

// TouristAttraction is the closest schema.org type for a kite spot: a place
// you travel to for an activity. geo coords let map-aware engines pin it.
export function spotSchema(spot: KiteSpot, overview?: string | null): JsonLdNode[] {
  const season = bestMonthsText(spot.bestMonths);
  const fallback =
    spot.description ??
    `${spot.name} is a kite, wing, and windsurf spot in ${spot.country}.`;
  // Prefer the rich overview (already covers season); otherwise append the
  // best-months line to the short fallback so the schema description isn't bare.
  const description = overview ?? (season ? `${fallback} ${season}` : fallback);
  return [
    {
      "@context": "https://schema.org",
      "@type": "TouristAttraction",
      "@id": `${SITE_URL}/spots/${spot.id}#place`,
      name: spot.name,
      description,
      url: `${SITE_URL}/spots/${spot.id}`,
      touristType: "Kitesurfing, wing foiling, windsurfing",
      address: {
        "@type": "PostalAddress",
        addressCountry: spot.country,
        ...(spot.closestCity ? { addressLocality: spot.closestCity } : {}),
      },
      geo: {
        "@type": "GeoCoordinates",
        latitude: spot.lat,
        longitude: spot.lon,
      },
    },
    breadcrumb([
      { name: "Home", path: "/" },
      { name: "Spots", path: "/spots" },
      { name: `${spot.name}, ${spot.country}`, path: `/spots/${spot.id}` },
    ]),
  ];
}

interface ArticleSchemaInput {
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  slug: string;
  basePath?: "guides" | "blog";
}

export function articleSchema(guide: ArticleSchemaInput): JsonLdNode[] {
  const base = guide.basePath ?? "guides";
  const url = `${SITE_URL}/${base}/${guide.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: guide.title,
      description: guide.description,
      datePublished: guide.publishedAt,
      dateModified: guide.updatedAt ?? guide.publishedAt,
      author: { "@type": "Organization", "@id": `${SITE_URL}/#organization` },
      publisher: { "@id": `${SITE_URL}/#organization` },
      mainEntityOfPage: url,
      url,
    },
    breadcrumb([
      { name: "Home", path: "/" },
      { name: base === "blog" ? "Blog" : "Guides", path: `/${base}` },
      { name: guide.title, path: `/${base}/${guide.slug}` },
    ]),
  ];
}

export function blogPostingSchema(post: Omit<ArticleSchemaInput, "basePath">): JsonLdNode[] {
  const url = `${SITE_URL}/blog/${post.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt ?? post.publishedAt,
      author: { "@type": "Organization", "@id": `${SITE_URL}/#organization` },
      publisher: { "@id": `${SITE_URL}/#organization` },
      mainEntityOfPage: url,
      url,
      isPartOf: {
        "@type": "Blog",
        "@id": `${SITE_URL}/blog#blog`,
        name: "The Wind Market Blog",
        url: `${SITE_URL}/blog`,
      },
    },
    breadcrumb([
      { name: "Home", path: "/" },
      { name: "Blog", path: "/blog" },
      { name: post.title, path: `/blog/${post.slug}` },
    ]),
  ];
}

export function locationSchema(loc: KiteLocation): JsonLdNode[] {
  const season = bestMonthsText(loc.bestMonths);
  const baseDesc =
    loc.description ??
    `${loc.name} is a kitesurfing destination in ${loc.country}.`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "TouristDestination",
      "@id": `${SITE_URL}/locations/${loc.slug}#place`,
      name: loc.name,
      description: season ? `${baseDesc} ${season}` : baseDesc,
      url: `${SITE_URL}/locations/${loc.slug}`,
      address: {
        "@type": "PostalAddress",
        addressCountry: loc.country,
      },
      geo: {
        "@type": "GeoCoordinates",
        latitude: loc.lat,
        longitude: loc.lon,
      },
      touristType: "Kitesurfing, wing foiling, windsurfing",
    },
    breadcrumb([
      { name: "Home", path: "/" },
      { name: "Spots", path: "/spots" },
      { name: `${loc.name}, ${loc.country}`, path: `/locations/${loc.slug}` },
    ]),
  ];
}

export interface DestinationSchemaInput {
  id: string;
  country: string;
  primaryAirport: string;
  centroid: { lat: number; lon: number };
  /** Display name derived from the first spot or the id */
  name: string;
  description?: string;
}

export function destinationSchema(dest: DestinationSchemaInput): JsonLdNode[] {
  const desc =
    dest.description ??
    `${dest.name} is a kite, wing, and windsurf destination in ${dest.country}. Fly into ${dest.primaryAirport}.`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "TouristDestination",
      "@id": `${SITE_URL}/destinations/${dest.id}#place`,
      name: dest.name,
      description: desc,
      url: `${SITE_URL}/destinations/${dest.id}`,
      touristType: "Kitesurfing, wing foiling, windsurfing",
      address: {
        "@type": "PostalAddress",
        addressCountry: dest.country,
      },
      geo: {
        "@type": "GeoCoordinates",
        latitude: dest.centroid.lat,
        longitude: dest.centroid.lon,
      },
    },
    breadcrumb([
      { name: "Home", path: "/" },
      { name: "Spots", path: "/spots" },
      { name: `${dest.name}, ${dest.country}`, path: `/destinations/${dest.id}` },
    ]),
  ];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export function faqSchema(items: FaqItem[]): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}
