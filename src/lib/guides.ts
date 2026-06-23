import { GUIDE_MANIFEST, type GuideEntry, type GuideFrontmatter } from "./guides-manifest";

export type { GuideEntry, GuideFrontmatter };

export function getAllGuides(): GuideEntry[] {
  return Object.values(GUIDE_MANIFEST).sort((a, b) => {
    const ad = a.frontmatter.publishedAt ?? "";
    const bd = b.frontmatter.publishedAt ?? "";
    return bd.localeCompare(ad);
  });
}

export function getGuideBySlug(slug: string): GuideEntry | null {
  return GUIDE_MANIFEST[slug] ?? null;
}

export function getAllGuideSlugs(): string[] {
  return Object.keys(GUIDE_MANIFEST);
}

export function getGuidesBySpotId(spotId: string): GuideEntry[] {
  return getAllGuides().filter((g) => g.frontmatter.spotIds?.includes(spotId));
}

export function getGuidesByDestinationId(destinationId: string): GuideEntry[] {
  return getAllGuides().filter((g) =>
    g.frontmatter.destinationIds?.includes(destinationId),
  );
}
