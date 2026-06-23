import Link from "next/link";
import { buildDestinations } from "@/lib/destinations";
import { Badge } from "@/components/ui/badge";

interface RelatedSpotsProps {
  destinationId: string;
}

export function RelatedSpots({ destinationId }: RelatedSpotsProps) {
  const dest = buildDestinations().find((d) => d.id === destinationId);
  if (!dest) {
    return (
      <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5 text-on-surface-variant text-sm">
        No destination found for &quot;{destinationId}&quot;.
      </div>
    );
  }
  return (
    <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5">
      <div className="mb-3 text-sm font-medium text-on-surface">
        Spots in this destination
      </div>
      <ul className="m-0 list-none space-y-2 p-0">
        {dest.spots.map((s) => (
          <li key={s.id} className="m-0">
            <Link
              href={`/spots/${s.id}`}
              className="flex items-center justify-between gap-3 rounded-lg p-2 ring-1 ring-transparent transition hover:bg-surface-container hover:ring-primary/30 no-underline"
            >
              <span className="text-sm font-medium text-on-surface">{s.name}</span>
              <span className="flex gap-1">
                {s.conditions.slice(0, 2).map((c) => (
                  <Badge key={c} label={c} variant={c} />
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
