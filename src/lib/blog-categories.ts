// The only blog categories. A post's frontmatter `category` must be one of
// these slugs (blog-content.test.ts enforces it); each gets /blog/category/<slug>.
export const BLOG_CATEGORIES = [
  {
    slug: "gear",
    label: "Gear",
    description: "Kites, bars, boards and harnesses: what to buy, what size and what to check.",
  },
  {
    slug: "locations",
    label: "Locations",
    description: "Spot guides: where to ride, which wind works where, and how to get there.",
  },
  {
    slug: "beginner",
    label: "Beginner",
    description: "What to know before and during your first kite sessions.",
  },
  {
    slug: "trip-planning",
    label: "Trip Planning",
    description: "Budgets, flights, board bags and picking the right week for wind.",
  },
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];
export type BlogCategorySlug = BlogCategory["slug"];

export function getBlogCategory(slug: string | undefined): BlogCategory | undefined {
  return BLOG_CATEGORIES.find((c) => c.slug === slug);
}
