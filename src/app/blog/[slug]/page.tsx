import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPostDate, getAllPostSlugs, getPostBySlug } from "@/lib/blog";
import { getBlogCategory } from "@/lib/blog-categories";
import { BlogHero } from "@/components/blog/BlogHero";
import { JsonLd } from "@/components/seo/json-ld";
import { blogPostingSchema } from "@/lib/seo";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";

export const dynamicParams = false;

export async function generateStaticParams() {
  return getAllPostSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return {};
  const { title, description, hero } = post.frontmatter;
  return {
    title,
    description,
    openGraph: { title, description, type: "article", ...(hero ? { images: [{ url: hero }] } : {}) },
    twitter: { card: "summary_large_image", title, description, ...(hero ? { images: [hero] } : {}) },
    alternates: { canonical: `/blog/${slug}` },
  };
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) notFound();

  const { Component, frontmatter } = post;
  const category = getBlogCategory(frontmatter.category);

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="blog" />
      <JsonLd
        data={blogPostingSchema({
          title: frontmatter.title,
          description: frontmatter.description,
          publishedAt: frontmatter.publishedAt,
          updatedAt: frontmatter.updatedAt,
          slug,
        })}
      />
      <main className="flex-1 mx-auto max-w-3xl w-full px-4 pt-24 pb-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-on-surface-variant">
          <nav aria-label="Breadcrumb">
            <Link href="/" className="hover:text-primary">Home</Link>
            <span className="mx-2">/</span>
            <Link href="/blog" className="hover:text-primary">Blog</Link>
            {category && (
              <>
                <span className="mx-2">/</span>
                <Link href={`/blog/category/${category.slug}`} className="hover:text-primary">{category.label}</Link>
              </>
            )}
          </nav>
          <div data-testid="post-date" className="text-xs">
            <time dateTime={frontmatter.publishedAt}>{formatPostDate(frontmatter.publishedAt)}</time>
            {frontmatter.updatedAt && frontmatter.updatedAt !== frontmatter.publishedAt && (
              <span>
                {" · Updated "}
                <time dateTime={frontmatter.updatedAt}>{formatPostDate(frontmatter.updatedAt)}</time>
              </span>
            )}
          </div>
        </div>
        <BlogHero
          src={frontmatter.hero}
          alt={frontmatter.heroAlt ?? frontmatter.title}
          credit={frontmatter.heroCredit}
        />
        <header className="mb-8">
          <h1 className="text-4xl font-bold text-on-surface">{frontmatter.title}</h1>
          <p className="mt-2 text-lg text-on-surface-variant">{frontmatter.description}</p>
        </header>
        <article className="prose prose-invert max-w-none prose-headings:text-on-surface prose-p:text-on-surface prose-a:text-primary prose-strong:text-on-surface">
          <Component />
        </article>
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}
