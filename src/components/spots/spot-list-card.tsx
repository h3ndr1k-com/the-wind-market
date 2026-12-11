import Link from "next/link";
import Image from "next/image";
import { getSpotImage } from "@/lib/spot-images";
import { formatWindSpeed } from "@/lib/units";
import { windFillStyle } from "@/lib/wind-color";
import type { KiteSpot, WindSpeedUnit } from "@/types";
import { countryRepeatsName, spotPlaceLabel } from "@/lib/spot-label";
import { coldWaterBadge } from "@/lib/water-temp";
import { notModelledNote } from "@/lib/climatology-coverage";

function formatBestMonths(months: number[]): string {
  if (!months.length) return "";
  const short = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) prev = sorted[i];
    else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  return ranges
    .map(([a, b]) => (a === b ? short[a - 1] : `${short[a - 1]}–${short[b - 1]}`))
    .join(", ");
}

export function SpotListCard({
  spot,
  monthIdx,
  index,
  windUnit = "knots",
}: {
  spot: KiteSpot;
  monthIdx: number;
  index: number;
  windUnit?: WindSpeedUnit;
}) {
  const meanKt = spot.meanWindKtsByMonth?.[monthIdx];
  const hoursPerDay = spot.kiteableHoursByMonth?.[monthIdx];
  const bestMonthsLabel = formatBestMonths(spot.bestMonths);
  const cold = coldWaterBadge(spot.id, monthIdx);
  const notModelled = notModelledNote(spot.id);

  return (
    <Link
      href={`/spots/${spot.id}?month=${monthIdx}`}
      className="spotlight-hover glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-36 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(spot.id)}
          alt={spotPlaceLabel(spot.name, spot.country)}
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
        {cold && (
          <div className="absolute top-3 right-3">
            <div
              data-cold-water={cold.level}
              title="Average sea temperature this month (NOAA, 1991–2020)"
              className={`px-2.5 py-1 rounded-full backdrop-blur-sm text-[10px] font-bold shadow-sm ${
                cold.level === "very-cold" ? "bg-sky-700/85 text-white" : "bg-sky-200/85 text-sky-950"
              }`}
            >
              {cold.label}
            </div>
          </div>
        )}
        {meanKt != null && (
          <div className="absolute bottom-3 right-3">
            <div
              className="px-2.5 py-1 rounded-full backdrop-blur-sm text-xs font-bold shadow-sm"
              style={windFillStyle(meanKt)}
            >
              {formatWindSpeed(meanKt, windUnit)}{" "}
              <span className="font-medium opacity-75">avg</span>
            </div>
          </div>
        )}
      </div>
      <div className="p-5 flex flex-col gap-2 flex-1">
        <div>
          {!countryRepeatsName(spot.name, spot.country) && (
            <div className="text-xs uppercase tracking-widest text-on-surface-variant/60 font-bold">
              {spot.country}
            </div>
          )}
          <div className="text-base font-bold text-on-surface leading-tight mt-0.5">
            {spot.name}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-on-surface-variant mt-auto">
          {bestMonthsLabel && (
            <span className="font-medium">Best: {bestMonthsLabel}</span>
          )}
          {hoursPerDay != null && (
            <>
              <span aria-hidden className="opacity-40">
                ·
              </span>
              <span>{hoursPerDay.toFixed(1)}h/day</span>
            </>
          )}
          {notModelled && (
            <span
              data-wind-not-modelled
              title={notModelled}
              className="px-1.5 py-0.5 rounded bg-surface-container-high text-[10px] font-bold uppercase tracking-wider"
            >
              Not modelled
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
