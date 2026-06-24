import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAllPostSlugs, getPostBySlug } from "@/lib/blog";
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
  const { title, description } = post.frontmatter;
  return {
    title: `${title} — The Wind Market`,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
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
        <nav className="mb-6 text-sm text-on-surface-variant">
          <Link href="/" className="hover:text-primary">Home</Link>
          <span className="mx-2">/</span>
          <Link href="/blog" className="hover:text-primary">Blog</Link>
        </nav>
        <header className="mb-8">
          <h1 className="text-4xl font-bold text-on-surface">{frontmatter.title}</h1>
          <p className="mt-2 text-lg text-on-surface-variant">{frontmatter.description}</p>
          <div className="mt-3 text-xs text-on-surface-variant">
            Published {new Date(frontmatter.publishedAt).toLocaleDateString("en-US", {
              year: "numeric", month: "long", day: "numeric",
            })}
          </div>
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
