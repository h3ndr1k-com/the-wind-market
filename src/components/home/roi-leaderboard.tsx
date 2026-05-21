"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { RankedSpot } from "@/types";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { useFlightPricesBatch, routeKey } from "@/hooks/useFlightPricesBatch";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { WindValueBlock } from "@/components/ui/wind-value-block";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";
import { usePriceRegistry } from "@/contexts/price-registry";

interface RoiLeaderboardProps {
  spots: RankedSpot[];
  loading: boolean;
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
}

type SortMode = "windValue" | "windOnly" | "bestPrice";

function getSkillLabel(spot: RankedSpot): string {
  const levels = spot.spot.skillLevels;
  if (levels.includes("advanced")) return "Expert";
  if (levels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-tertiary";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

// One row — its own component so useFlightPrice is per-spot (not per-table),
// and the Wind Value score can incorporate the live price without blocking
// the other rows.
function LeaderboardRow({
  ranked,
  rank,
  origin,
  depart,
  returnDate,
}: {
  ranked: RankedSpot;
  rank: number;
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
}) {
  const skillLabel = getSkillLabel(ranked);

  const { price, loading, unavailable, unavailableDeepLink } = useFlightPrice({
    origin: origin || null,
    destination: ranked.spot.nearestAirport,
    depart: depart ?? null,
    returnDate: returnDate ?? null,
    spotId: ranked.spot.id,
  });

  const windValueScore = useMemo(() => {
    const rideablePct = kiteableHoursPct(ranked.forecast, 12);
    const flightCost = price ? parseFloat(price.amount) : null;
    return calculateWindValueScore({
      avgWindKts: ranked.avgWindSpeedKts,
      rideableHoursPct: rideablePct,
      estimatedFlightCost: flightCost,
    });
  }, [ranked.forecast, ranked.avgWindSpeedKts, price]);

  return (
    <tr className="bg-surface-container hover:bg-surface-container-high transition-colors group cursor-pointer shadow-sm border border-outline-variant/10">
      <td
        className={`px-3 sm:px-8 py-4 sm:py-6 rounded-l-2xl font-headline font-bold italic ${
          rank === 1 ? "text-primary" : "text-on-surface-variant"
        }`}
      >
        #{String(rank).padStart(2, "0")}
      </td>
      <td className="px-3 sm:px-8 py-4 sm:py-6">
        <Link href={`/spots/${ranked.spot.id}`} className="flex flex-col">
          <span className="text-on-surface font-bold text-sm sm:text-base">
            {ranked.spot.name}, {ranked.spot.country}
          </span>
          <span className="sm:hidden text-[10px] text-on-surface-variant mt-0.5">
            <span className={`font-bold uppercase ${getSkillColor(skillLabel)}`}>{skillLabel}</span>
            <span> · {Math.round(ranked.avgWindSpeedKts)} kts</span>
          </span>
        </Link>
      </td>
      <td className="hidden sm:table-cell px-8 py-6">
        <div className="flex flex-col">
          <span
            className={`text-[10px] font-bold uppercase ${getSkillColor(skillLabel)}`}
          >
            {skillLabel}
          </span>
          <span className="text-[10px] text-on-surface-variant">
            Water:{" "}
            {ranked.spot.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join("/")}
          </span>
        </div>
      </td>
      <td className="hidden sm:table-cell px-8 py-6">
        <div className="flex items-center gap-3">
          <span className="font-bold">{Math.round(ranked.avgWindSpeedKts)}</span>
          <span className="text-[10px] text-on-surface-variant">kts avg</span>
        </div>
      </td>
      {origin && (
        <td className="hidden sm:table-cell px-8 py-6">
          <FlightPriceChip
            status={
              loading ? "loading" : unavailable || !price ? "unavailable" : "price"
            }
            price={price}
            unavailableDeepLink={unavailableDeepLink}
            size="sm"
          />
        </td>
      )}
      <td className="px-3 sm:px-8 py-4 sm:py-6 text-right rounded-r-2xl">
        <div className="flex justify-end">
          <WindValueBlock score={windValueScore} variant="compact" />
        </div>
      </td>
    </tr>
  );
}

export function RoiLeaderboard({
  spots,
  loading,
  origin,
  depart,
  returnDate,
}: RoiLeaderboardProps) {
  const [sortMode, setSortMode] = useState<SortMode>("windValue");
  const [limit, setLimit] = useState(5);

  // Drop dead-air spots (0 kiteable days / 0 avg wind) — they have no flight
  // value and shouldn't pad the "Best Holiday Value" list.
  const eligible = useMemo(
    () =>
      spots.filter(
        (s) =>
          s.forecast.length === 0 ||
          ((s.kiteableDaysPct ?? 0) > 0 && s.avgWindSpeedKts > 0),
      ),
    [spots],
  );

  // Lift flight prices for the visible windScore-ordered slice so we can sort
  // "Best Price" by them. We use a slightly oversized window (max(limit, 20))
  // so that switching to bestPrice has enough candidates to shuffle into the
  // top 5, without fetching every spot on the page.
  const priceWindow = Math.max(limit, 20);
  const windRanked = useMemo(
    () => [...eligible].sort((a, b) => b.windScore - a.windScore),
    [eligible],
  );
  const priceRoutes = useMemo(
    () =>
      origin && depart
        ? windRanked.slice(0, priceWindow).map((r) => ({
            origin,
            destination: r.spot.nearestAirport,
            depart,
            returnDate: returnDate ?? undefined,
          }))
        : [],
    [windRanked, origin, depart, returnDate, priceWindow],
  );
  const { prices: liftedPrices } = useFlightPricesBatch(priceRoutes);

  // Client-side sort. bestPrice reads the PriceRegistry (populated by
  // LeaderboardRow via useFlightPrice's optional spotId registration).
  // Unresolved prices sink to bottom via Number.POSITIVE_INFINITY sentinel.
  // RANK-01/02/05 — Phase 2.4.
  const priceMap = usePriceRegistry();

  const sorted = useMemo(() => {
    const list = [...eligible];
    switch (sortMode) {
      case "windOnly":
        return list.sort((a, b) => b.windScore - a.windScore);
      case "bestPrice": {
        const priceOf = (s: RankedSpot): number => {
          const v = priceMap.get(s.spot.id);
          return typeof v === "number" ? v : Number.POSITIVE_INFINITY;
        };
        return list.sort((a, b) => {
          const pa = priceOf(a);
          const pb = priceOf(b);
          if (pa === pb) return b.windScore - a.windScore;
          return pa - pb;
        });
      }
      case "windValue":
      default:
        return list.sort((a, b) => b.windScore - a.windScore);
    }
  }, [eligible, sortMode, liftedPrices, origin, depart, priceMap]);

  const topSpots = sorted.slice(0, limit);

  return (
    <section className="px-4 sm:px-6 md:px-12 mb-16 sm:mb-24">
      <div className="mb-6 sm:mb-8">
        <h2 className="text-[10px] sm:text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
          Algorithm Pick
        </h2>
        <h3 className="text-2xl sm:text-3xl font-headline font-bold">Best Holiday Value</h3>
        <p className="text-sm sm:text-base text-on-surface-variant mt-2 max-w-lg">
          Spots ranked by the Wind Value score — good wind relative to what the
          flight costs.
        </p>
      </div>

      {/* Sort buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 mb-5 sm:mb-6">
        <span className="text-[10px] uppercase tracking-widest font-bold text-outline">
          Sort By
        </span>
        <div className="flex flex-wrap gap-2 -mx-1 sm:mx-0 overflow-x-auto no-scrollbar">
          {(["windValue", "windOnly", "bestPrice"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => {
                setSortMode(mode);
                setLimit(5); // Reset limit when sorting changes
              }}
              className={`px-4 sm:px-5 min-h-[40px] rounded-lg text-[10px] font-bold tracking-widest uppercase whitespace-nowrap transition-all active:scale-95 ${
                sortMode === mode
                  ? "border-2 border-primary bg-primary/10 text-primary"
                  : "border border-outline-variant/30 bg-surface-container-highest/20 text-on-surface-variant hover:bg-surface-container-highest/40"
              }`}
            >
              {mode === "windValue"
                ? "Wind Value"
                : mode === "windOnly"
                  ? "Wind Only"
                  : "Best Price"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table
            className="w-full text-left border-separate"
            style={{ borderSpacing: "0 8px" }}
          >
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-tertiary font-bold">
                <th className="px-3 sm:px-8 py-3 sm:py-4 w-12 sm:w-16">Rank</th>
                <th className="px-3 sm:px-8 py-3 sm:py-4">Destination</th>
                <th className="hidden sm:table-cell px-8 py-4">Profile</th>
                <th className="hidden sm:table-cell px-8 py-4">Wind</th>
                {origin && <th className="hidden sm:table-cell px-8 py-4">Flight</th>}
                <th className="px-3 sm:px-8 py-3 sm:py-4 text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <tr
                      key={i}
                      className="animate-pulse bg-surface-container shadow-sm border border-outline-variant/10"
                    >
                      <td className="px-3 sm:px-8 py-4 sm:py-6 rounded-l-2xl">
                        <div className="h-5 w-8 bg-surface-container rounded" />
                      </td>
                      <td className="px-3 sm:px-8 py-4 sm:py-6">
                        <div className="h-5 w-32 bg-surface-container rounded" />
                      </td>
                      <td className="hidden sm:table-cell px-8 py-6">
                        <div className="h-5 w-20 bg-surface-container rounded" />
                      </td>
                      <td className="hidden sm:table-cell px-8 py-6">
                        <div className="h-5 w-16 bg-surface-container rounded" />
                      </td>
                      {origin && (
                        <td className="hidden sm:table-cell px-8 py-6">
                          <div className="h-5 w-20 bg-surface-container rounded" />
                        </td>
                      )}
                      <td className="px-3 sm:px-8 py-4 sm:py-6 rounded-r-2xl">
                        <div className="h-5 w-20 bg-surface-container rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                : topSpots.map((ranked, i) => (
                    <LeaderboardRow
                      key={ranked.spot.id}
                      ranked={ranked}
                      rank={i + 1}
                      origin={origin}
                      depart={depart}
                      returnDate={returnDate}
                    />
                  ))}
            </tbody>
          </table>
        </div>
      </div>

      {!loading && limit < sorted.length && (
        <div className="flex justify-center mt-6">
          <button
            onClick={() => setLimit((prev) => prev + 5)}
            className="px-6 py-3 bg-primary text-on-primary border-2 border-white/20 rounded-full text-[10px] font-bold uppercase tracking-widest hover:bg-primary-container hover:border-white/40 transition-colors shadow-sm"
          >
            Load More Spots
          </button>
        </div>
      )}
    </section>
  );
}
