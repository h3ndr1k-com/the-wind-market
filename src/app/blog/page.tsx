import type { Metadata } from "next";
import { getAllPosts } from "@/lib/blog";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { CategoryFilter } from "@/components/blog/CategoryFilter";
import { PostList } from "@/components/blog/PostList";

export const metadata: Metadata = {
  title: "Blog",
  description: "Kite travel guides, gear advice, destination roundups, and beginner tips from The Wind Market.",
  alternates: { canonical: "/blog" },
};

export default function BlogIndexPage() {
  const posts = getAllPosts();
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="blog" />
      <main className="flex-1 mx-auto max-w-3xl w-full px-4 pt-24 pb-12">
        <header className="mb-6">
          <h1 className="text-4xl font-bold text-on-surface">Blog</h1>
          <p className="mt-2 text-on-surface-variant">
            Spot guides, gear picks, destination roundups, and tips for kite travel.
          </p>
        </header>
        <CategoryFilter />
        <PostList posts={posts} />
      </main>
      <Footer />
      <BottomNav />
    </div>
  );
}
