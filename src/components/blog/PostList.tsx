import Image from "next/image";
import Link from "next/link";
import type { BlogEntry } from "@/lib/blog";
import { formatPostDate } from "@/lib/blog";
import { getBlogCategory } from "@/lib/blog-categories";

export function PostList({ posts }: { posts: BlogEntry[] }) {
  if (posts.length === 0) {
    return <p className="text-on-surface-variant">No posts here yet. Check back soon.</p>;
  }
  return (
    <ul className="grid gap-4 list-none p-0 m-0">
      {posts.map((p) => {
        const category = getBlogCategory(p.frontmatter.category);
        return (
          <li key={p.slug} className="m-0">
            <Link
              href={`/blog/${p.slug}`}
              className="flex flex-col overflow-hidden rounded-2xl bg-surface-container-high ring-1 ring-black/5 transition hover:ring-primary/40 no-underline sm:flex-row"
            >
              {p.frontmatter.hero && (
                <div className="relative aspect-[16/9] w-full shrink-0 bg-surface-container sm:aspect-auto sm:w-64">
                  <Image src={p.frontmatter.hero} alt="" fill sizes="(min-width: 640px) 256px, 100vw" className="object-cover object-[80%_50%]" />
                </div>
              )}
              <div className="p-5">
                <div className="mb-2 flex items-center gap-2">
                  {category && (
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                      {category.label}
                    </span>
                  )}
                  <span className="text-xs text-on-surface-variant">{formatPostDate(p.frontmatter.publishedAt)}</span>
                </div>
                <h2 className="m-0 text-xl font-semibold text-on-surface">{p.frontmatter.title}</h2>
                <p className="mt-1 text-sm text-on-surface-variant">{p.frontmatter.description}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
