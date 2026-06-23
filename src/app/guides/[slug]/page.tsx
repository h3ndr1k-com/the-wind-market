import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAllGuideSlugs, getGuideBySlug } from "@/lib/guides";
import { JsonLd } from "@/components/seo/json-ld";
import { articleSchema } from "@/lib/seo";

export const dynamicParams = false;

export async function generateStaticParams() {
  return getAllGuideSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return {};
  const { title, description } = guide.frontmatter;
  return {
    title: `${title} — The Wind Market`,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
    alternates: { canonical: `/guides/${slug}` },
  };
}

export default async function GuidePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const { Component, frontmatter } = guide;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-24 pb-16">
      <JsonLd
        data={articleSchema({
          title: frontmatter.title,
          description: frontmatter.description,
          publishedAt: frontmatter.publishedAt,
          updatedAt: frontmatter.updatedAt,
          slug,
        })}
      />
      <nav className="mb-6 text-sm text-on-surface-variant">
        <Link href="/" className="hover:text-primary">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/guides" className="hover:text-primary">Guides</Link>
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
  );
}
