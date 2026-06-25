import type { Metadata } from "next";
import Link from "next/link";
import { getAllPosts } from "@/lib/blog";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";

export const metadata: Metadata = {
  title: "Blog — The Wind Market",
  description: "Kite travel guides, gear advice, destination roundups, and beginner tips from The Wind Market.",
  alternates: { canonical: "/blog" },
};

const CATEGORY_LABELS: Record<string, string> = {
  "spot-guide": "Spot Guide",
  "gear": "Gear",
  "destinations": "Destinations",
  "beginner": "Beginner",
};

export default function BlogIndexPage() {
  const posts = getAllPosts();
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="blog" />
      <main className="flex-1 mx-auto max-w-3xl w-full px-4 pt-24 pb-12">
        <header className="mb-8">
          <h1 className="text-4xl font-bold text-on-surface">Blog</h1>
          <p className="mt-2 text-on-surface-variant">
            Spot guides, gear picks, destination roundups, and tips for kite travel.
          </p>
        </header>
        {posts.length === 0 ? (
          <p className="text-on-surface-variant">No posts yet — check back soon.</p>
        ) : (
          <ul className="grid gap-4 list-none p-0 m-0">
            {posts.map((p) => (
              <li key={p.slug} className="m-0">
                <Link
                  href={`/blog/${p.slug}`}
                  className="block rounded-2xl bg-surface-container-high p-5 ring-1 ring-black/5 transition hover:ring-primary/40 no-underline"
                >
                  <div className="flex items-center gap-2 mb-2">
                    {p.frontmatter.category && (
                      <span className="text-[10px] font-bold uppercase tracking-wider rounded-full bg-primary/15 text-primary px-2 py-0.5">
                        {CATEGORY_LABELS[p.frontmatter.category] ?? p.frontmatter.category}
                      </span>
                    )}
                    <span className="text-xs text-on-surface-variant">
                      {new Date(p.frontmatter.publishedAt).toLocaleDateString("en-US", {
                        year: "numeric", month: "long", day: "numeric",
                      })}
                    </span>
                  </div>
                  <h2 className="text-xl font-semibold text-on-surface m-0">
                    {p.frontmatter.title}
                  </h2>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    {p.frontmatter.description}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}
