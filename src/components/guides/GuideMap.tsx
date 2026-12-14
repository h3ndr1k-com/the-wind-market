import Link from "next/link";
import { getSpotById } from "@/lib/spots-db";
import { GuideMapClient, type GuideMapPoint } from "./GuideMapClient";

/**
 * Map of one or more spots for a blog post or guide. Use in MDX: <GuideMap ids={["tarifa"]} />
 *
 * Spot coordinates are tuned for the wind forecast and can sit offshore. For a
 * close-up map, `pins` moves a marker onto the beach itself, e.g.
 * pins={{ tarifa: [36.03, -5.624] }} (lat, lon from OpenStreetMap).
 */
export function GuideMap({
  ids,
  caption,
  pins,
}: {
  ids: string[];
  caption?: string;
  pins?: Record<string, [number, number]>;
}) {
  const points: GuideMapPoint[] = ids.flatMap((id) => {
    const spot = getSpotById(id);
    if (!spot) return [];
    const [lat, lon] = pins?.[id] ?? [spot.lat, spot.lon];
    return [{ id: spot.id, name: spot.name, lat, lon }];
  });
  if (points.length === 0) return null;
  return (
    <figure className="not-prose my-8">
      <div className="h-72 w-full overflow-hidden rounded-2xl ring-1 ring-black/5 sm:h-96" data-testid="guide-map">
        <GuideMapClient points={points} />
      </div>
      <figcaption className="mt-2 text-sm text-on-surface-variant">
        {caption ? `${caption} ` : ""}
        {points.map((p, i) => (
          <span key={p.id}>
            {i > 0 && " · "}
            <Link href={`/spots/${p.id}`} className="text-primary hover:underline">
              {p.name}
            </Link>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
