import { BLOG_MANIFEST, type BlogEntry, type BlogFrontmatter } from "./blog-manifest";

export type { BlogEntry, BlogFrontmatter };

export function getAllPosts(): BlogEntry[] {
  return Object.values(BLOG_MANIFEST).sort((a, b) => {
    const ad = a.frontmatter.publishedAt ?? "";
    const bd = b.frontmatter.publishedAt ?? "";
    return bd.localeCompare(ad);
  });
}

export function getPostBySlug(slug: string): BlogEntry | null {
  return BLOG_MANIFEST[slug] ?? null;
}

export function getAllPostSlugs(): string[] {
  return Object.keys(BLOG_MANIFEST);
}

export function getPostsByCategory(category: string): BlogEntry[] {
  return getAllPosts().filter((p) => p.frontmatter.category === category);
}

export function getPostsByTag(tag: string): BlogEntry[] {
  return getAllPosts().filter((p) => p.frontmatter.tags?.includes(tag));
}

export function getPostsBySpotId(spotId: string): BlogEntry[] {
  return getAllPosts().filter((p) => p.frontmatter.spotIds?.includes(spotId));
}

/**
 * "2026-06-20" -> "June 20, 2026". Formats in UTC so a date-only string never
 * shows as the previous day on a server or browser west of UTC.
 */
export function formatPostDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
