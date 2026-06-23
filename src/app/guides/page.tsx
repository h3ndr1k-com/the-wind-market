import type { Metadata } from "next";
import Link from "next/link";
import { getAllGuides } from "@/lib/guides";

export const metadata: Metadata = {
  title: "Guides — The Wind Market",
  description: "Kite travel guides: spot breakdowns, season picks, and trip-planning advice for the world's best wind destinations.",
  alternates: { canonical: "/guides" },
};

export default function GuidesIndexPage() {
  const guides = getAllGuides();
  return (
    <main className="mx-auto max-w-3xl px-4 pt-24 pb-12">
      <header className="mb-8">
        <h1 className="text-4xl font-bold text-on-surface">Guides</h1>
        <p className="mt-2 text-on-surface-variant">
          Spot picks, season timing, and trip planning for kite travel.
        </p>
      </header>
      {guides.length === 0 ? (
        <p className="text-on-surface-variant">No guides yet — check back soon.</p>
      ) : (
        <ul className="grid gap-4 list-none p-0 m-0">
          {guides.map((g) => (
            <li key={g.slug} className="m-0">
              <Link
                href={`/guides/${g.slug}`}
                className="block rounded-2xl bg-surface-container-high p-5 ring-1 ring-black/5 transition hover:ring-primary/40 no-underline"
              >
                <h2 className="text-xl font-semibold text-on-surface m-0">
                  {g.frontmatter.title}
                </h2>
                <p className="mt-1 text-sm text-on-surface-variant">
                  {g.frontmatter.description}
                </p>
                <div className="mt-2 text-xs text-on-surface-variant">
                  {new Date(g.frontmatter.publishedAt).toLocaleDateString("en-US", {
                    year: "numeric", month: "long", day: "numeric",
                  })}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
