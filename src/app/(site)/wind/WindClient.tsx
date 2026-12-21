"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { countryToFlag } from "@/lib/country-flag";
import { ForecastTable } from "@/components/spots/forecast-table";
import { WindProfileChart } from "@/components/spots/wind-profile-chart";
import { groupForecastByDay, isDayKiteableAt } from "@/lib/scoring";
import { useWindData } from "@/hooks/useWindData";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import type { HourlyWind, KiteSpot } from "@/types";
import { spotPlaceLabel } from "@/lib/spot-label";

// Wind that counts as "kiteable" — matches the kiteableHoursByMonth definition
// (>= 12 kt, the riding threshold) used across the app's climatology.
const KITEABLE_KTS = 12;

function formatDate(iso: string): string | null {
  if (!iso) return null;
  const d = new Date(iso + (iso.length === 10 ? "T12:00:00" : ""));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

// Compact forecast stats derived inline from the 14-day hourly series — no
// extra fetch, no scoring import. Kiteable days = days whose peak wind clears
// the threshold; avg/peak over all hours; latest available water temp.
function forecastStats(hourly: HourlyWind[], spotId: string) {
  if (hourly.length === 0) {
    return { kiteableDays: 0, totalDays: 0, avgKts: null as number | null, peakKts: null as number | null, waterTempC: null as number | null };
  }
  const days = groupForecastByDay(hourly, "kite", spotId);
  let sum = 0;
  let peak = 0;
  let waterTempC: number | null = null;
  for (const h of hourly) {
    sum += h.windSpeedKts;
    if (h.windSpeedKts > peak) peak = h.windSpeedKts;
    if (typeof h.seaTempC === "number") waterTempC = h.seaTempC;
  }
  const kiteableDays = days.filter((d) =>
    isDayKiteableAt(d, spotId, KITEABLE_KTS),
  ).length;
  return {
    kiteableDays,
    totalDays: days.length,
    avgKts: Math.round(sum / hourly.length),
    peakKts: Math.round(peak),
    waterTempC: waterTempC != null ? Math.round(waterTempC) : null,
  };
}

export function WindClient({
  spot: spotProp,
  initialHourly,
}: {
  /** Resolved on the server from ?spot=; null when unknown. */
  spot: KiteSpot | null;
  /** Server-read cached forecast for first paint; null when not available. */
  initialHourly: HourlyWind[] | null;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { sportMode } = useSportMode();

  const spotId = searchParams.get("spot") || "";
  const depart = searchParams.get("depart") || "";
  const returnDate = searchParams.get("return") || "";
  const origin = searchParams.get("origin") || "";

  // The server resolves the spot for the URL it rendered; guard against a
  // client-side ?spot= change racing the next server render.
  const spot = spotProp && spotProp.id === spotId ? spotProp : undefined;
  const initialForecasts = useMemo(
    () =>
      spotProp && initialHourly && initialHourly.length > 0
        ? new Map([[spotProp.id, initialHourly]])
        : null,
    [spotProp, initialHourly],
  );

  const { forecasts, loading } = useWindData(spotId ? [spotId] : [], {
    initial: initialForecasts,
  });
  const hourly = useMemo<HourlyWind[]>(
    () => forecasts?.get(spotId) ?? [],
    [forecasts, spotId],
  );
  const stats = useMemo(() => forecastStats(hourly, spotId), [hourly, spotId]);

  // Highlight the departure month on the wind-by-month chart when we have it.
  const departMonthIdx = useMemo(() => {
    if (!depart) return undefined;
    const d = new Date(depart + "T12:00:00");
    return Number.isNaN(d.getTime()) ? undefined : d.getMonth();
  }, [depart]);

  // Preserve trip context on the "full spot page" link.
  const spotHref = useMemo(() => {
    if (!spot) return "/deals";
    const params = new URLSearchParams();
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (origin) params.set("origin", origin);
    const qs = params.toString();
    return qs ? `/spots/${spot.id}?${qs}` : `/spots/${spot.id}`;
  }, [spot, depart, returnDate, origin]);

  const departDayLabel = formatDate(depart);
  const returnDayLabel = formatDate(returnDate);

  if (!spot) {
    return (
      <>
        <TopNav />
        <main className="pt-20 pb-16 min-h-screen">
          <div className="px-6 md:px-12 py-8 max-w-3xl mx-auto text-center">
            <span className="material-symbols-outlined text-5xl text-outline mb-4 block">air</span>
            <p className="text-on-surface text-lg mb-2">Spot not found.</p>
            <Link href="/deals" className="text-sm text-primary hover:underline">
              Back to deals
            </Link>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  return (
    <>
      <TopNav />

      <main className="pt-20 pb-16 min-h-screen">
        <div className="px-6 md:px-12 py-8 max-w-3xl mx-auto">
          <button
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                router.back();
              } else {
                router.push("/deals");
              }
            }}
            className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
          >
            <span className="material-symbols-outlined text-sm">arrow_back</span>
            Back
          </button>

          <h1 className="text-3xl md:text-4xl font-headline font-bold tracking-tighter mb-1">
            <span className="text-primary italic">Wind</span>
            <span className="mx-3 text-outline">·</span>
            {spot.name}
          </h1>
          <p className="text-on-surface text-lg mb-1">
            {countryToFlag(spot.country)} {spotPlaceLabel(spot.name, spot.country)}
          </p>
          {(departDayLabel || returnDayLabel) && (
            <p className="text-sm text-on-surface-variant mb-8">
              {departDayLabel ?? depart}
              {returnDayLabel && (
                <>
                  <span className="mx-2">·</span>
                  Return {returnDayLabel}
                </>
              )}
            </p>
          )}

          {/* Wind at a glance */}
          {loading && hourly.length === 0 ? (
            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8"
              data-testid="wind-tiles-loading"
              aria-busy="true"
              aria-label="Loading forecast"
            >
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[76px] rounded-xl border border-white/15 bg-surface-container-low animate-pulse"
                />
              ))}
            </div>
          ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
            <StatTile
              label="Kiteable days"
              value={stats.totalDays > 0 ? `${stats.kiteableDays}/${stats.totalDays}` : "—"}
              hint="next 2 weeks"
            />
            <StatTile label="Avg wind" value={stats.avgKts != null ? `${stats.avgKts} kt` : "—"} hint="forecast" />
            <StatTile label="Peak wind" value={stats.peakKts != null ? `${stats.peakKts} kt` : "—"} hint="forecast" />
            <StatTile
              label="Water"
              value={stats.waterTempC != null ? `${stats.waterTempC}°C` : "—"}
              hint={stats.waterTempC != null ? "sea temp" : "inland / n/a"}
            />
          </div>
          )}

          {/* 14-day forecast */}
          <section className="mb-10">
            <div className="flex items-center gap-3 mb-4">
              <span className="material-symbols-outlined text-primary">calendar_today</span>
              <h2 className="font-headline text-2xl font-bold uppercase tracking-tight">14-Day Forecast</h2>
            </div>
            {loading && hourly.length === 0 ? (
              <div className="min-h-[420px] bg-surface-container-low rounded-2xl border-2 border-white/15 animate-pulse" />
            ) : hourly.length === 0 ? (
              <p className="text-sm text-on-surface-variant">No live forecast available for this spot right now.</p>
            ) : (
              <ForecastTable hourly={hourly} sportMode={sportMode} />
            )}
          </section>

          {/* Wind by month */}
          <section className="mb-8">
            <div className="flex items-center gap-3 mb-4">
              <span className="material-symbols-outlined text-primary">insights</span>
              <h2 className="font-headline text-2xl font-bold uppercase tracking-tight">Wind by Month</h2>
            </div>
            {spot.kiteableHoursByMonth && spot.kiteableHoursByMonth.length === 12 ? (
              <WindProfileChart
                kiteableHoursByMonth={spot.kiteableHoursByMonth}
                meanWindKtsByMonth={spot.meanWindKtsByMonth}
                currentMonthIdx={new Date().getMonth()}
                searchMonthIdx={departMonthIdx}
              />
            ) : (
              <p className="text-sm text-on-surface-variant">Monthly wind climatology isn&apos;t available for this spot yet.</p>
            )}
          </section>

          <Link
            href={spotHref}
            className="block text-center text-sm text-on-surface-variant hover:text-primary transition-colors"
          >
            View full {spot.name} spot details →
          </Link>
        </div>
      </main>

      <Footer />
    </>
  );
}

function StatTile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-white/15 bg-surface-container-low px-3 py-3">
      <div className="text-[10px] uppercase tracking-widest text-on-surface-variant/70">{label}</div>
      <div className="text-xl font-bold text-on-surface tabular-nums">{value}</div>
      <div className="text-[10px] text-on-surface-variant/50">{hint}</div>
    </div>
  );
}
