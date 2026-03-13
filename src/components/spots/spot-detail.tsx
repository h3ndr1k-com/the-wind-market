import Link from "next/link";
import { KiteSpot } from "@/types";
import { DayForecast } from "@/lib/scoring";
import { Badge } from "@/components/ui/badge";
import { WindBar } from "@/components/ui/wind-bar";
import { degreesToCardinal, windQualityLabel, windQualityBg } from "@/lib/utils";

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function DayCard({ day }: { day: DayForecast }) {
  const date = new Date(day.date + "T12:00:00Z");
  const dayName = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const dateStr = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const cardinal = degreesToCardinal(day.dominantDirection);
  const label = windQualityLabel(day.avgSpeedKts);
  const badgeClass = windQualityBg(day.avgSpeedKts);
  const isGood = day.score >= 60;

  return (
    <div
      className={`rounded-xl border p-3 flex flex-col gap-2 ${
        isGood ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{dayName}</p>
          <p className="text-xs text-slate-400">{dateStr}</p>
        </div>
        <span className={`text-xs font-semibold rounded-full px-2 py-0.5 shrink-0 ${badgeClass}`}>
          {label}
        </span>
      </div>

      <div className="flex items-baseline gap-1.5">
        <span className="text-2xl font-bold text-slate-900">{Math.round(day.avgSpeedKts)}</span>
        <span className="text-xs text-slate-500">kts {cardinal}</span>
      </div>

      <WindBar
        hourlyData={day.daytime.length > 0 ? day.daytime : day.all}
        compact
        maxBars={11}
      />

      <p className="text-xs text-slate-500">
        {day.kiteableHours}h kiteable
      </p>
    </div>
  );
}

interface SpotDetailProps {
  spot: KiteSpot;
  days: DayForecast[];
}

export function SpotDetail({ spot, days }: SpotDetailProps) {
  const today = new Date().toISOString().split("T")[0];
  const todayForecast = days.find((d) => d.date === today) ?? days[0];

  return (
    <main className="min-h-screen bg-white">
      {/* Hero */}
      <section className="relative bg-gradient-to-br from-kite-950 via-kite-800 to-kite-600 overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-10 left-10 w-72 h-72 rounded-full bg-white blur-3xl" />
          <div className="absolute bottom-0 right-10 w-96 h-96 rounded-full bg-kite-400 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-white/60 hover:text-white mb-8 transition-colors"
          >
            ← All spots
          </Link>

          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
            <div>
              <h1 className="text-3xl md:text-5xl font-bold text-white">{spot.name}</h1>
              <p className="text-lg text-white/60 mt-1">{spot.country}</p>
              <p className="text-base text-white/70 mt-3 max-w-2xl leading-relaxed">
                {spot.description}
              </p>
            </div>

            {todayForecast && (
              <div className="shrink-0 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-5 min-w-[180px]">
                <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-2">
                  Today
                </p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-bold text-white">
                    {Math.round(todayForecast.avgSpeedKts)}
                  </span>
                  <span className="text-sm text-white/60">kts</span>
                </div>
                <p className="text-sm text-white/70 mt-1">
                  {degreesToCardinal(todayForecast.dominantDirection)} · Gusts{" "}
                  {Math.round(todayForecast.peakSpeedKts)} kts
                </p>
                <p className="text-xs text-white/50 mt-1">
                  {todayForecast.kiteableHours}h kiteable
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 14-day forecast */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
        <h2 className="text-xl md:text-2xl font-bold text-slate-900 mb-1">
          14-Day Wind Forecast
        </h2>
        <p className="text-sm text-slate-500 mb-6">Daytime hours (8 am – 6 pm local)</p>

        {days.length === 0 ? (
          <p className="text-slate-400 text-sm">No forecast data available.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {days.slice(0, 14).map((day) => (
              <DayCard key={day.date} day={day} />
            ))}
          </div>
        )}
      </section>

      {/* Spot info */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 md:pb-20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Conditions */}
          <div className="rounded-2xl border border-slate-200 p-6 space-y-5">
            <h3 className="text-lg font-bold text-slate-900">Spot Details</h3>

            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Water Conditions
              </p>
              <div className="flex flex-wrap gap-2">
                {spot.conditions.map((c) => (
                  <Badge key={c} label={c} variant={c} />
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Skill Level
              </p>
              <div className="flex flex-wrap gap-2">
                {spot.skillLevels.map((s) => (
                  <Badge key={s} label={s} variant={s} />
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Nearest Airport
              </p>
              <span className="inline-block text-sm font-semibold text-slate-700 font-mono bg-slate-100 px-3 py-1.5 rounded-lg">
                {spot.nearestAirport}
              </span>
            </div>
          </div>

          {/* Best months */}
          <div className="rounded-2xl border border-slate-200 p-6">
            <h3 className="text-lg font-bold text-slate-900 mb-4">Best Months</h3>
            <div className="grid grid-cols-6 gap-2">
              {MONTH_NAMES.map((name, i) => {
                const month = i + 1;
                const isBest = spot.bestMonths.includes(month);
                return (
                  <div
                    key={name}
                    className={`rounded-lg py-2 text-center text-xs font-semibold ${
                      isBest
                        ? "bg-kite-500 text-white"
                        : "bg-slate-100 text-slate-400"
                    }`}
                  >
                    {name}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-slate-400 mt-3">Blue = prime kite season</p>
          </div>
        </div>

        {/* Flight CTA (Phase 3 placeholder) */}
        <div className="mt-6 rounded-2xl bg-gradient-to-r from-kite-50 to-sky-50 border border-kite-100 p-6 text-center">
          <p className="text-sm font-medium text-slate-500">
            ✈️ Flight search to {spot.nearestAirport} — coming soon
          </p>
        </div>
      </section>
    </main>
  );
}
