import type { Metadata } from "next";
import Link from "next/link";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { getSpotImageCredit, type PhotoCredit } from "@/lib/spot-image-credits";
import { KITE_SPOTS } from "@/lib/spots-data";

export const metadata: Metadata = {
  title: "Photo credits",
  description: "Authors and licences of the Wikimedia Commons photos on The Wind Market.",
  alternates: { canonical: "/photo-credits" },
};

/** One row per photo, with every spot that shows it. */
function creditRows() {
  const rows = new Map<string, { credit: PhotoCredit; spots: { id: string; name: string }[] }>();
  for (const { id, name } of KITE_SPOTS) {
    const credit = getSpotImageCredit(id);
    if (!credit) continue;
    const row = rows.get(credit.source) ?? { credit, spots: [] };
    row.spots.push({ id, name });
    rows.set(credit.source, row);
  }
  return [...rows.values()].sort((a, b) => a.spots[0].name.localeCompare(b.spots[0].name));
}

export default function PhotoCreditsPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-3xl mx-auto px-6 pt-28 pb-16 text-on-surface">
        <h1 className="text-3xl font-display tracking-tight mb-2">Photo credits</h1>
        <p className="text-sm text-on-surface-variant mb-8">
          These spot photos come from Wikimedia Commons. Each is shown cropped or resized, under the licence listed.
        </p>
        <ul className="space-y-3 text-sm text-on-surface-variant">
          {creditRows().map(({ credit, spots }) => (
            <li key={credit.source}>
              {spots.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && ", "}
                  <Link href={`/spots/${s.id}`} className="text-primary hover:underline">
                    {s.name}
                  </Link>
                </span>
              ))}
              :{" "}
              <a href={credit.source} target="_blank" rel="noopener noreferrer" className="underline">
                {credit.author}
              </a>
              ,{" "}
              {credit.licenseUrl ? (
                <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  {credit.license}
                </a>
              ) : (
                credit.license
              )}
            </li>
          ))}
        </ul>
      </main>
      <Footer />
    </div>
  );
}
