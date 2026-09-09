"use client";

import Link from "next/link";
import Image from "next/image";
import { useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { getSpotImage } from "@/lib/spot-images";
import { formatWindSpeed } from "@/lib/units";
import { windFillStyle } from "@/lib/wind-color";
import { countryToFlag } from "@/lib/country-flag";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import type { KiteSpot } from "@/types";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// Spots listing — reached from the homepage "Best wind by month" country
// cards. Pure wind/spot browsing: a grid of every spot in the country, ranked
// by the selected month's climatology. NO flights/deals — clicking a spot
// opens its detail page. Reads ?country=<name>&month=<0-11>&q=<search>.
export function SpotsListClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { sportMode } = useSportMode();
  const { profile } = useProfile();
  const windUnit = profile.preferences.windSpeedUnit;

  const country = searchParams.get("country") || "";
  const query = (searchParams.get("q") || "").trim().toLowerCase();
  const monthParam = searchParams.get("month");
  // 0-indexed month; default to the current month when absent.
  const monthIdx = useMemo(() => {
    const n = monthParam != null ? Number(monthParam) : NaN;
    return Number.isInteger(n) && n >= 0 && n <= 11 ? n : new Date().getMonth();
  }, [monthParam]);

  const spots = useMemo<KiteSpot[]>(() => {
    let pool = country
      ? KITE_SPOTS.filter((s) => s.country === country)
      : KITE_SPOTS;
    if (query) {
      pool = pool.filter(
        (s) =>
          s.name.toLowerCase().includes(query) ||
          s.country.toLowerCase().includes(query) ||
          s.id.toLowerCase().includes(query) ||
          (s.closestCity?.toLowerCase().includes(query) ?? false),
      );
    }
    return rankSpotsByClimatology(pool, monthIdx + 1, sportMode);
  }, [country, query, monthIdx, sportMode]);

  return (
    <>
      <TopNav />

      <main className="pt-20 pb-16 min-h-screen">
        <div className="px-6 md:px-12 py-8 max-w-6xl mx-auto">
          <button
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) router.back();
              else router.push("/");
            }}
            className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
          >
            <span className="material-symbols-outlined text-sm">arrow_back</span>
            Back
          </button>

          <h1 className="text-3xl md:text-4xl font-headline font-bold tracking-tighter mb-1">
            {query ? (
              <>
                Spots matching{" "}
                <span className="text-primary italic">&ldquo;{searchParams.get("q")}&rdquo;</span>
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
            {query ? "" : ` · ranked by ${MONTHS[monthIdx]} wind (10-year climatology)`}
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

function formatBestMonths(months: number[]): string {
  if (!months.length) return "";
  const short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) prev = sorted[i];
    else { ranges.push([start, prev]); start = sorted[i]; prev = sorted[i]; }
  }
  ranges.push([start, prev]);
  return ranges.map(([a, b]) => (a === b ? short[a - 1] : `${short[a - 1]}–${short[b - 1]}`)).join(", ");
}

function SpotListCard({
  spot, monthIdx, index, windUnit,
}: {
  spot: KiteSpot;
  monthIdx: number;
  index: number;
  windUnit: import("@/types").WindSpeedUnit;
}) {
  const meanKt = spot.meanWindKtsByMonth?.[monthIdx];
  const hoursPerDay = spot.kiteableHoursByMonth?.[monthIdx];
  const bestMonthsLabel = formatBestMonths(spot.bestMonths);

  return (
    <Link
      href={`/spots/${spot.id}?month=${monthIdx}`}
      className="spotlight-hover glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-36 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(spot.id)}
          alt={`${spot.name}, ${spot.country}`}
          fill
          sizes="(max-width: 768px) 100vw, 320px"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
        <div className="absolute top-3 left-3">
          <div className="px-2.5 py-1 rounded-full bg-surface-container/80 backdrop-blur-sm text-[10px] uppercase tracking-widest font-bold text-primary">
            #{index + 1}
          </div>
        </div>
        {meanKt != null && (
          <div className="absolute bottom-3 right-3">
            <div
              className="px-2.5 py-1 rounded-full backdrop-blur-sm text-xs font-bold shadow-sm"
              style={windFillStyle(meanKt)}
            >
              {formatWindSpeed(meanKt, windUnit)} <span className="font-medium opacity-75">avg</span>
            </div>
          </div>
        )}
      </div>
      <div className="p-5 flex flex-col gap-2 flex-1">
        <div>
          <div className="text-xs uppercase tracking-widest text-on-surface-variant/60 font-bold">
            {spot.country}
          </div>
          <div className="text-base font-bold text-on-surface leading-tight mt-0.5">{spot.name}</div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-on-surface-variant mt-auto">
          {bestMonthsLabel && <span className="font-medium">Best: {bestMonthsLabel}</span>}
          {hoursPerDay != null && (
            <>
              <span aria-hidden className="opacity-40">·</span>
              <span>{hoursPerDay.toFixed(1)}h/day</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}
