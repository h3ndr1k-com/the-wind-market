import Image from "next/image";
import Link from "next/link";
import { PhotoCreditLine } from "@/components/spots/PhotoCreditLine";
import { getSpotImageCredit } from "@/lib/spot-image-credits";
import { getSpotImage } from "@/lib/spot-images";
import { Badge } from "@/components/ui/badge";
import { getSpotById } from "@/lib/spots-db";

interface SpotCardProps {
  id: string;
}

export function SpotCard({ id }: SpotCardProps) {
  const spot = getSpotById(id);
  if (!spot) {
    return (
      <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5 text-on-surface-variant">
        Spot &quot;{id}&quot; not found.
      </div>
    );
  }
  const image = getSpotImage(spot.id);
  const credit = getSpotImageCredit(spot.id);
  return (
    <div className="my-6">
    <Link
      href={`/spots/${spot.id}`}
      className="block overflow-hidden rounded-2xl bg-surface-container-high ring-1 ring-black/5 transition hover:ring-primary/40 no-underline"
    >
      <div className="not-prose relative aspect-[16/9] w-full bg-surface-container">
        <Image
          src={image}
          alt={spot.name}
          fill
          sizes="(max-width: 768px) 100vw, 700px"
          className="object-cover"
        />
      </div>
      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold text-on-surface m-0">{spot.name}</h3>
          <span className="text-sm text-on-surface-variant">{spot.country}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {spot.conditions.map((c) => (
            <Badge key={c} label={c} variant={c} />
          ))}
          {spot.skillLevels.slice(0, 1).map((s) => (
            <Badge key={s} label={s} variant={s} />
          ))}
        </div>
        <div className="mt-3 text-sm text-primary">View spot →</div>
      </div>
    </Link>
    {credit && <PhotoCreditLine credit={credit} className="mt-1.5 text-on-surface-variant" />}
    </div>
  );
}
