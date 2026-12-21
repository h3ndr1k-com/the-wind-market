import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPostsByCategory } from "@/lib/blog";
import { BLOG_CATEGORIES, getBlogCategory } from "@/lib/blog-categories";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { CategoryFilter } from "@/components/blog/CategoryFilter";
import { PostList } from "@/components/blog/PostList";

export const dynamicParams = false;

export function generateStaticParams() {
  return BLOG_CATEGORIES.map((c) => ({ category: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category } = await params;
  const c = getBlogCategory(category);
  if (!c) return {};
  return {
    title: `${c.label} | Blog`,
    description: c.description,
    alternates: { canonical: `/blog/category/${c.slug}` },
  };
}

export default async function BlogCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const c = getBlogCategory(category);
  if (!c) notFound();
  const posts = getPostsByCategory(c.slug);
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="blog" />
      <main className="flex-1 mx-auto max-w-3xl w-full px-4 pt-24 pb-12">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm text-on-surface-variant">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <Link href="/blog" className="hover:text-primary">Blog</Link>
        </nav>
        <header className="mb-6">
          <h1 className="text-4xl font-bold text-on-surface">{c.label}</h1>
          <p className="mt-2 text-on-surface-variant">{c.description}</p>
        </header>
        <CategoryFilter active={c.slug} />
        <PostList posts={posts} />
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}
