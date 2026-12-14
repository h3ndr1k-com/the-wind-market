import Link from "next/link";
import { BLOG_CATEGORIES } from "@/lib/blog-categories";

/** Filter buttons above the post list. Each one is a real page so Google can index it. */
export function CategoryFilter({ active }: { active?: string }) {
  const items: { slug?: string; label: string; href: string }[] = [
    { label: "All", href: "/blog" },
    ...BLOG_CATEGORIES.map((c) => ({ slug: c.slug, label: c.label, href: `/blog/category/${c.slug}` })),
  ];
  return (
    <nav aria-label="Blog categories" className="mb-6 flex flex-wrap gap-2">
      {items.map((item) => {
        const isActive = item.slug === active;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={
              isActive
                ? "rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-on-primary no-underline"
                : "rounded-full bg-surface-container-high px-4 py-1.5 text-sm text-on-surface-variant ring-1 ring-black/5 no-underline transition hover:text-primary hover:ring-primary/40"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
