import Image from "next/image";
import Link from "next/link";
import { KiteSpot, KiteLocation } from "@/types";
import { DayForecast } from "@/lib/scoring";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function getSkillLabel(spot: KiteSpot): string {
  if (spot.skillLevels.includes("advanced")) return "Expert";
  if (spot.skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-error";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

function getSkillIcon(label: string): string {
  if (label === "Expert") return "skull";
  if (label === "Intermediate") return "trending_up";
  return "child_care";
}

function getPriceLevel(spot: KiteSpot): { display: string; dim: string } {
  const country = spot.country.toLowerCase();
  if (
    country.includes("egypt") ||
    country.includes("vietnam") ||
    country.includes("philippines") ||
    country.includes("morocco")
  ) {
    return { display: "$", dim: "$$$" };
  }
  if (
    country.includes("brazil") ||
    country.includes("mexico") ||
    country.includes("greece") ||
    country.includes("canary")
  ) {
    return { display: "$$", dim: "$$" };
  }
  return { display: "$$$", dim: "$" };
}

function getBestSeasonLabel(spot: KiteSpot): string {
  const months = spot.bestMonths.sort((a, b) => a - b);
  if (months.length === 0) return "Year-round";
  return `${MONTH_NAMES_SHORT[months[0] - 1]} - ${MONTH_NAMES_SHORT[months[months.length - 1] - 1]}`;
}

interface SpotDetailProps {
  spot: KiteSpot;
  days: DayForecast[];
  location?: KiteLocation | null;
}

export function SpotDetail({ spot, days, location }: SpotDetailProps) {
  const today = new Date().toISOString().split("T")[0];
  const todayForecast = days.find((d) => d.date === today) ?? days[0];
  const skillLabel = getSkillLabel(spot);
  const price = getPriceLevel(spot);

  // Calculate aggregate scores
  const recentDays = days.slice(0, 7);
  const avgScore =
    recentDays.length > 0
      ? recentDays.reduce((sum, d) => sum + d.score, 0) / recentDays.length
      : 0;
  const windScore = (avgScore / 10).toFixed(1);

  // Reliability: % of days with score >= 60
  const reliableDays = recentDays.filter((d) => d.score >= 60).length;
  const reliabilityPct =
    recentDays.length > 0
      ? Math.round((reliableDays / recentDays.length) * 100)
      : 0;

  // Consistency: based on stddev of speeds
  const speeds = recentDays.map((d) => d.avgSpeedKts);
  const meanSpeed =
    speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const variance =
    speeds.length > 1
      ? speeds.reduce((sum, s) => sum + (s - meanSpeed) ** 2, 0) /
        speeds.length
      : 0;
  const stdev = Math.sqrt(variance);
  const consistencyPct = Math.min(100, Math.max(20, Math.round(100 - stdev * 5)));

  // Speed range
  const minSpeed = speeds.length > 0 ? Math.round(Math.min(...speeds)) : 0;
  const maxSpeed = speeds.length > 0 ? Math.round(Math.max(...speeds)) : 0;

  // ROI score (simulated)
  const roiScore = Math.min(9.9, Number(windScore) * 0.85 + 1.5).toFixed(1);

  // Riding time %
  const totalDaytimeHours = recentDays.reduce(
    (sum, d) => sum + (d.daytime.length > 0 ? d.daytime.length : d.all.length),
    0
  );
  const kiteableHours = recentDays.reduce((sum, d) => sum + d.kiteableHours, 0);
  const ridingPct =
    totalDaytimeHours > 0
      ? Math.round((kiteableHours / totalDaytimeHours) * 100)
      : 0;

  // Wind direction label
  const windDir = todayForecast
    ? degreesToCardinal(todayForecast.dominantDirection)
    : "N/A";

  return (
    <>
      {/* Top Navigation */}
      <header className="fixed top-0 w-full z-50 bg-surface-dim/40 backdrop-blur-xl flex justify-between items-center px-6 h-16">
        <div className="flex items-center gap-4">
          <Link
            href={location ? `/locations/${location.slug}` : "/"}
            className="text-primary hover:opacity-80 transition-opacity"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </Link>
          <h1 className="font-headline font-bold text-lg tracking-tight text-on-surface">
            Spot Details
          </h1>
        </div>
        <button className="text-primary hover:opacity-80 transition-opacity">
          <span className="material-symbols-outlined">favorite</span>
        </button>
      </header>

      <main className="pb-32">
        {/* Hero Image */}
        <section className="relative h-[530px] w-full overflow-hidden bg-surface-container">
          <Image
            src={getSpotImage(spot.locationSlug)}
            alt={`${spot.name}, ${spot.country}`}
            fill
            priority
            className="object-cover"
            sizes="100vw"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-surface-dim via-surface-dim/40 to-transparent" />
          <div className="absolute bottom-0 left-0 p-8 w-full">
            <div className="flex flex-col gap-2">
              <span className="text-primary font-headline font-bold tracking-[0.2em] uppercase text-xs">
                {spot.country}
              </span>
              <h2 className="text-5xl md:text-7xl font-headline font-bold tracking-tighter text-glow">
                {spot.name}
              </h2>
            </div>
          </div>
        </section>

        <div className="px-6 -mt-8 relative z-10 flex flex-col gap-8">
          {/* Quick Stats Bento */}
          <section className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div className="glass-panel p-6 rounded-xl flex flex-col gap-1">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Rating
              </span>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-headline font-semibold text-primary">
                  {(3.5 + avgScore / 25).toFixed(1)}
                </span>
                <span
                  className="material-symbols-outlined text-sm text-tertiary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  star
                </span>
              </div>
            </div>

            <div className="glass-panel p-6 rounded-xl flex flex-col gap-1">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Value
              </span>
              <div className="flex items-center gap-1">
                <span className="text-2xl font-headline font-semibold text-primary">
                  {price.display}
                </span>
                <span className="text-on-surface-variant/40 text-2xl font-headline font-semibold">
                  {price.dim}
                </span>
              </div>
            </div>

            <div className="glass-panel p-6 rounded-xl col-span-2 md:col-span-1 flex flex-col gap-1 border-l-2 border-error/50">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Difficulty
              </span>
              <div className="flex items-center gap-3">
                <span
                  className={`text-2xl font-headline font-semibold ${getSkillColor(skillLabel)}`}
                >
                  {skillLabel}
                </span>
                <span
                  className={`material-symbols-outlined ${getSkillColor(skillLabel)}`}
                >
                  {getSkillIcon(skillLabel)}
                </span>
              </div>
            </div>
          </section>

          {/* Score Breakdown */}
          <section className="grid md:grid-cols-2 gap-6">
            {/* Wind Score */}
            <div className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
              <div className="flex justify-between items-end mb-8">
                <div>
                  <h3 className="font-headline text-2xl font-bold">
                    Wind Score
                  </h3>
                  <p className="text-on-surface-variant text-sm">
                    Precision Performance Data
                  </p>
                </div>
                <span className="text-4xl font-headline font-bold text-primary italic">
                  {windScore}
                </span>
              </div>

              <div className="flex flex-col md:flex-row gap-8 items-center md:items-start">
                <div className="flex-1 w-full space-y-6">
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                      <span>Reliability</span>
                      <span className="text-primary">{reliabilityPct}%</span>
                    </div>
                    <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${reliabilityPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                      <span>Strength</span>
                      <span className="text-primary">
                        {minSpeed}-{maxSpeed}kts
                      </span>
                    </div>
                    <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{
                          width: `${Math.min(100, (meanSpeed / 30) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                      <span>Consistency</span>
                      <span className="text-primary">
                        {consistencyPct >= 80
                          ? "Steady"
                          : consistencyPct >= 50
                            ? "Variable"
                            : "Gusty"}
                      </span>
                    </div>
                    <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${consistencyPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Wind Rose */}
                <div className="relative w-32 h-32 shrink-0 bg-[radial-gradient(circle,rgba(59,130,246,0.1)_0%,transparent_70%)] rounded-full flex items-center justify-center border border-primary/20">
                  <div className="absolute inset-0 flex items-center justify-center text-[8px] text-on-surface-variant/40 font-bold tracking-tighter uppercase">
                    <span className="absolute top-1">N</span>
                    <span className="absolute right-1">E</span>
                    <span className="absolute bottom-1">S</span>
                    <span className="absolute left-1">W</span>
                  </div>
                  <svg
                    className="w-24 h-24"
                    viewBox="0 0 100 100"
                    style={{
                      transform: `rotate(${todayForecast ? todayForecast.dominantDirection - 45 : 0}deg)`,
                    }}
                  >
                    <path
                      className="fill-primary/40 stroke-primary/60"
                      d="M 50 50 L 50 10 A 40 40 0 0 1 90 50 Z"
                      strokeWidth="1"
                    />
                    <path
                      className="fill-tertiary/20 stroke-tertiary/40"
                      d="M 50 50 L 90 50 A 40 40 0 0 1 50 90 Z"
                      strokeWidth="1"
                    />
                    <path
                      className="fill-error/20 stroke-error/40"
                      d="M 50 50 L 10 50 A 40 40 0 0 1 50 10 Z"
                      strokeWidth="1"
                    />
                    <circle className="fill-primary" cx="50" cy="50" r="2" />
                    <line
                      className="stroke-primary"
                      strokeLinecap="round"
                      strokeWidth="3"
                      x1="50"
                      x2="75"
                      y1="50"
                      y2="25"
                    />
                  </svg>
                  <span className="absolute -bottom-6 text-[10px] font-bold text-primary uppercase tracking-widest">
                    Wind Rose
                  </span>
                </div>
              </div>
            </div>

            {/* ROI Score */}
            <div className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
              <div className="flex justify-between items-end mb-8">
                <div>
                  <h3 className="font-headline text-2xl font-bold">
                    ROI Score
                  </h3>
                  <p className="text-on-surface-variant text-sm">
                    Adventure Value Analysis
                  </p>
                </div>
                <span className="text-4xl font-headline font-bold text-tertiary italic">
                  {roiScore}
                </span>
              </div>
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Flight Cost</span>
                    <span className="text-tertiary">
                      {price.display.length <= 1 ? "Budget" : price.display.length === 2 ? "Moderate" : "Premium"}
                    </span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div
                      className="h-full bg-tertiary"
                      style={{
                        width: `${100 - price.display.length * 20}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Accommodation</span>
                    <span className="text-tertiary">Premium Value</span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div className="h-full bg-tertiary" style={{ width: "85%" }} />
                  </div>
                </div>

                {/* Riding Time */}
                <div className="space-y-3 pt-2">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                      Total Riding Time
                    </span>
                    <span className="text-xl font-headline font-bold text-white">
                      {ridingPct}
                      <span className="text-xs text-on-surface-variant ml-1">
                        %
                      </span>
                    </span>
                  </div>
                  <div className="relative h-4 w-full rounded-full overflow-hidden bg-surface-container-highest ring-1 ring-white/5">
                    <div className="absolute inset-0 riding-time-gradient opacity-60" />
                    <div
                      className="absolute top-0 bottom-0 w-1.5 bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)] z-10 rounded-full"
                      style={{ left: `${ridingPct}%` }}
                    />
                    <div className="absolute inset-0 bg-black/20" />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Conditions */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  waves
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Water Type
                </span>
                <span className="text-lg font-headline font-semibold">
                  {spot.conditions
                    .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
                    .join(" / ")}
                </span>
              </div>
            </div>

            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  air
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Wind Direction
                </span>
                <span className="text-lg font-headline font-semibold">
                  {windDir}
                </span>
              </div>
            </div>

            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  calendar_month
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Best Season
                </span>
                <span className="text-lg font-headline font-semibold">
                  {getBestSeasonLabel(spot)}
                </span>
              </div>
            </div>
          </section>

          {/* 14-Day Forecast */}
          <section className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
            <div className="flex items-center gap-3 mb-6">
              <span className="material-symbols-outlined text-primary">
                calendar_today
              </span>
              <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
                14-Day Forecast
              </h3>
            </div>

            {days.length === 0 ? (
              <p className="text-on-surface-variant text-sm">
                No forecast data available.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {days.slice(0, 14).map((day) => {
                  const date = new Date(day.date + "T12:00:00Z");
                  const dayName = date.toLocaleDateString("en-US", {
                    weekday: "short",
                    timeZone: "UTC",
                  });
                  const dateStr = date.toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                  });
                  const isGood = day.score >= 60;

                  return (
                    <div
                      key={day.date}
                      className={`rounded-xl p-4 flex flex-col gap-2 border ${
                        isGood
                          ? "border-primary/30 bg-primary/5"
                          : "border-outline-variant/10 bg-surface-container"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-on-surface-variant uppercase">
                            {dayName}
                          </p>
                          <p className="text-[10px] text-outline">{dateStr}</p>
                        </div>
                        {isGood && (
                          <span className="material-symbols-outlined text-sm text-primary">
                            check_circle
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-bold font-headline">
                          {Math.round(day.avgSpeedKts)}
                        </span>
                        <span className="text-xs text-on-surface-variant">
                          kts
                        </span>
                      </div>
                      <div className="text-[10px] text-on-surface-variant">
                        {degreesToCardinal(day.dominantDirection)} &middot;{" "}
                        {day.kiteableHours}h
                      </div>
                      {/* Mini bar */}
                      <div className="h-1 bg-surface-container-highest rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isGood ? "bg-primary" : "bg-outline"}`}
                          style={{ width: `${Math.min(100, day.score)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Description */}
          <section className="relative py-8">
            <div className="flex items-center gap-4 mb-6">
              <div className="h-[1px] flex-grow bg-outline-variant/30" />
              <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                Technical Overview
              </h4>
              <div className="h-[1px] flex-grow bg-outline-variant/30" />
            </div>
            <p className="text-on-surface-variant leading-relaxed text-lg max-w-3xl">
              {spot.description}
            </p>
          </section>
        </div>
      </main>

      {/* Book CTA */}
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full px-6 max-w-xl z-50">
        <button className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-2xl shadow-primary/20 active:scale-[0.98] transition-all group">
          <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
            Book This Trip
          </span>
          <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </button>
      </div>

      {/* Bottom Nav */}
      <nav className="fixed bottom-0 left-0 w-full flex justify-around items-center px-4 pb-6 pt-3 bg-surface-dim z-50 border-t border-on-surface/10 shadow-[0_-4px_24px_rgba(0,0,0,0.4)]">
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-primary bg-primary/10 rounded-xl px-3 py-1"
        >
          <span className="material-symbols-outlined">explore</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Explore
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">sailing</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Trips
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">wind_power</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Alerts
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">person</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Profile
          </span>
        </Link>
      </nav>
    </>
  );
}
