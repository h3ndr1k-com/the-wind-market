"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { countryToFlag } from "@/lib/country-flag";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import type { KiteSpot } from "@/types";
import { SpotListCard } from "@/components/spots/spot-list-card";
import {
  buildSpotsList,
  SPOTS_LIST_MONTHS,
  type SpotsListParams,
} from "@/lib/spots-list-page";

interface SpotsListClientProps {
  listParams: SpotsListParams;
  initialSpots: KiteSpot[];
  rawQuery?: string;
}

export function SpotsListClient({
  listParams,
  initialSpots,
  rawQuery,
}: SpotsListClientProps) {
  const router = useRouter();
  const { sportMode } = useSportMode();
  const { profile } = useProfile();
  const windUnit = profile.preferences.windSpeedUnit;

  const { country, query, monthIdx } = listParams;

  const spots = useMemo(() => {
    if (sportMode === "kite") return initialSpots;
    return buildSpotsList(listParams, sportMode);
  }, [sportMode, listParams, initialSpots]);

  const displayQuery = rawQuery?.trim() ?? query;

  return (
    <>
      <TopNav />

      <main className="pt-20 pb-16 min-h-screen">
        <div className="px-6 md:px-12 py-8 max-w-6xl mx-auto">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1)
                router.back();
              else router.push("/");
            }}
            className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
          >
            <span className="material-symbols-outlined text-sm">arrow_back</span>
            Back
          </button>

          <h1 className="text-3xl md:text-4xl font-headline font-bold tracking-tighter mb-1">
            {displayQuery ? (
              <>
                Spots matching{" "}
                <span className="text-primary italic">&ldquo;{displayQuery}&rdquo;</span>
              </>
            ) : country ? (
              <>
                <span className="mr-2">{countryToFlag(country)}</span>
                Kite spots in <span className="text-primary italic">{country}</span>
              </>
            ) : (
              <>Top kite spots</>
            )}
          </h1>
          <p className="text-sm text-on-surface-variant mb-8">
            {spots.length} spot{spots.length === 1 ? "" : "s"}
            {displayQuery
              ? ""
              : ` · ranked by ${SPOTS_LIST_MONTHS[monthIdx]} wind (10-year climatology)`}
          </p>

          {spots.length === 0 ? (
            <p className="text-sm text-on-surface-variant py-12 text-center">
              No spots found for this selection.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {spots.map((spot, i) => (
                <SpotListCard
                  key={spot.id}
                  spot={spot}
                  monthIdx={monthIdx}
                  index={i}
                  windUnit={windUnit}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </>
  );
}
