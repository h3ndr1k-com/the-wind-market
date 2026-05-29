"use client";

import Link from "next/link";
import { useMemo } from "react";
import { FlightPrice, RankedSpot } from "@/types";
import {
  calculateRoiScore,
  calculateWindValueScore,
  kiteableHoursPct,
} from "@/lib/scoring";
import { degreesToCardinal } from "@/lib/utils";
import { countryToFlag } from "@/lib/country-flag";
import { getAirportByIata } from "@/lib/airports";
import { classifyDeal } from "@/lib/deal-tier";
import { formatTransferLabel } from "@/lib/destinations";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { useFlightPriceAnalysis } from "@/hooks/useFlightPriceAnalysis";
import { useRegisterPrice } from "@/contexts/price-registry";
import { StarRating } from "@/components/ui/star-rating";
import { formatCurrencyAmount } from "@/lib/currencies";

type SortMode = "windValue" | "windOnly" | "bestPrice";

interface SpotDealCardProps {
  ranked: RankedSpot;
  rank: number;
  tripDays: number;
  origin: string;
  depart: string | null;
  returnDate: string | null;
  sortMode?: SortMode;
  maxPriceUsd?: number | null;
  // Optional pre-computed riding-time %. Passed when the parent uses a
  // non-default rideable threshold (e.g. /deals filters). When omitted, the
  // card computes against the standard 12-kt floor.
  ridePctOverride?: number | null;
  // Optional injected price from a parent that batches fetches (e.g. /deals
  // sorting by best price). undefined = card fetches its own; null = parent
  // confirmed no price available; FlightPrice = use this and skip the hook.
  injectedPrice?: FlightPrice | null;
}

function formatDateRange(depart: string | null, returnDate: string | null): string | null {
  if (!depart) return null;
  const d = parseISO(depart);
  const r = returnDate ? parseISO(returnDate) : null;
  if (!d) return null;
  if (!r) return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} → ${r.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function parseISO(iso: string): Date | null {
  const d = new Date(iso + "T12:00:00");
  return Number.isNaN(d.getTime()) ? null : d;
}

function getSkillLabel(spot: RankedSpot["spot"]): string {
  if (spot.skillLevels.includes("advanced")) return "Expert";
  if (spot.skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-tertiary";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

export function SpotDealCard({
  ranked,
  rank,
  tripDays,
  origin,
  depart,
  returnDate,
  sortMode,
  maxPriceUsd = null,
  ridePctOverride,
  injectedPrice,
}: SpotDealCardProps) {
  const skill = getSkillLabel(ranked.spot);
  const windDir = degreesToCardinal(ranked.dominantDirection);
  const flag = countryToFlag(ranked.spot.country);

  // When the parent injects a price, short-circuit the hook by passing null
  // origin (the hook returns nulls immediately and skips the fetch).
  const hasInjected = injectedPrice !== undefined;
  const live = useFlightPrice({
    origin: hasInjected ? null : origin || null,
    destination: ranked.spot.nearestAirport,
    depart,
    returnDate,
    spotId: ranked.spot.id,
  });
  const price = hasInjected ? injectedPrice : live.price;
  const loading = hasInjected ? false : live.loading;
  const unavailable = hasInjected ? injectedPrice === null : live.unavailable;

  // Broadcast the FINAL displayed price to the PriceRegistry so parent sort
  // (DealsClient bestPrice) sees it regardless of source (injected vs live).
  // useFlightPrice already registers when it owns the fetch; this handles the
  // injected-price branch where the hook short-circuits.
  const registeredPrice: number | null | undefined = hasInjected
    ? injectedPrice
      ? parseFloat(injectedPrice.amount)
      : null
    : undefined; // non-injected path: useFlightPrice does the registration
  useRegisterPrice(ranked.spot.id, registeredPrice);

  const { quartiles } = useFlightPriceAnalysis({
    origin: origin || null,
    destination: ranked.spot.nearestAirport,
    departureDate: depart,
    currency: price?.currency,
  });

  const deal = price
    ? classifyDeal(parseFloat(price.amount), quartiles, price.currency)
    : { tier: "normal" as const, discountPct: 0 };

  // Compute riding-time % internally so the card works even when the parent
  // doesn't pre-compute it (e.g. /explore). Parent override wins when set.
  const computedRidePct = useMemo(
    () => kiteableHoursPct(ranked.forecast, 12),
    [ranked.forecast]
  );
  const ridePct = ridePctOverride ?? computedRidePct;

  // Wind Value on /deals = % riding time ÷ flight price. When price is
  // unknown (Duffel has no inventory for the route, prefetch hasn't
  // landed yet), fall back to wind-quality stars so the card still
  // surfaces a useful rating instead of "—". The two are different
  // metrics — labelled accordingly below — but for ranking/visual
  // purposes the wind-only score keeps the card informative.
  const roiScore = calculateRoiScore({
    ridingTimePct: ridePct,
    flightCost: price ? parseFloat(price.amount) : null,
  });
  const windOnlyScore = calculateWindValueScore({
    avgWindKts: ranked.avgWindSpeedKts,
    rideableHoursPct: ridePct,
    kiteableDaysPct: ranked.kiteableDaysPct,
  });
  const hasPrice = roiScore.raw != null;
  const windValueScore = hasPrice
    ? roiScore
    : { raw: null as number | null, stars: windOnlyScore.stars };
  const isEpic = windValueScore.stars >= 4.5;

  // Budget filter is opt-in via maxPriceUsd. Same hide-card behavior as
  // DealsClient — explore page passes null and never hides.
  if (maxPriceUsd != null && origin) {
    if (unavailable) return null;
    if (price && parseFloat(price.amount) > maxPriceUsd) return null;
  }

  const dateRange = formatDateRange(depart, returnDate);
  const priceCurrency = price?.currency ?? "";
  const priceAmount = price ? Math.round(parseFloat(price.amount)) : null;

  // Build /flights query for Zone 3. Only include keys that have values so
  // the URL stays clean when origin is empty (link target still navigates,
  // and FlightsClient handles the missing-origin error case explicitly).
  const flightHref = (() => {
    const params = new URLSearchParams();
    if (origin) params.set("origin", origin);
    params.set("destination", ranked.spot.nearestAirport);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    params.set("spot", ranked.spot.id);
    return `/flights?${params.toString()}`;
  })();

  // Build /spots/<id> link with the trip context preserved — depart/return
  // drive the Best Season tile and the Wind Distribution period on the
  // spot page, so the dates the user picked a deal on must carry through.
  const spotHref = (() => {
    const params = new URLSearchParams();
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (origin) params.set("origin", origin);
    // Forward the flight price so the spot page's Wind Value tile blends
    // wind quality + flight value instead of falling back to wind-quality
    // only — otherwise the same spot can show 1.9★ on /deals and 4.6★ here.
    if (priceAmount != null) params.set("price", String(priceAmount));
    const qs = params.toString();
    return qs ? `/spots/${ranked.spot.id}?${qs}` : `/spots/${ranked.spot.id}`;
  })();

  // Build /wind link for the focused wind page (14-day forecast + wind-by-month
  // + stats) — the wind equivalent of the /flights "Check flight" page.
  const windHref = (() => {
    const params = new URLSearchParams();
    params.set("spot", ranked.spot.id);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (origin) params.set("origin", origin);
    return `/wind?${params.toString()}`;
  })();

  return (
    <div className="bg-surface-container-low rounded-2xl border-2 border-white/35 hover:border-white/60 shadow-lg shadow-black/20 transition-all duration-300 overflow-hidden group">
      <div className="h-1 bg-gradient-to-r from-primary to-tertiary opacity-80 group-hover:opacity-100 transition-opacity" />

      <div className="p-4 sm:p-6">
        <Link
          href={spotHref}
          className="flex items-start justify-between mb-3 sm:mb-4"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl font-headline font-bold text-primary italic">
              #{String(rank).padStart(2, "0")}
            </span>
            <div>
              <h3 className="text-xl font-headline font-bold tracking-tight">
                {ranked.spot.name}
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-on-surface-variant">
                  {ranked.spot.country}
                </span>
                <span className="w-1 h-1 bg-outline-variant rounded-full" />
                <span
                  className={`text-[10px] uppercase font-bold ${getSkillColor(skill)}`}
                >
                  {skill}
                </span>
              </div>
            </div>
          </div>

          {/* Header right slot reserved for the Epic flag only — the star
              rating used to live here too but it's now the headline of the
              Wind Value card below, so showing it twice was redundant. */}
          {isEpic && (
            <div className="flex flex-col items-end gap-1">
              <span className="text-[9px] uppercase tracking-widest font-bold text-primary px-2 py-1 rounded-full bg-primary/10">
                Epic
              </span>
            </div>
          )}
        </Link>

        <div className="flex flex-col gap-2 sm:grid sm:grid-cols-3 sm:gap-4 mb-3 sm:mb-4">
          {/* Zone 1 — WIND VALUE. Stars on top (the symbol), score below.
              Eyes parse iconography ~5x faster than numbers, so the rating
              should land before the digits do.
              Mobile layout: horizontal row — label + stars on the left,
              numeric score on the right, detail line below. */}
          <Link
            href={spotHref}
            className={`spotlight-hover rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windValue"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-[10px] text-on-surface sm:text-on-surface-variant font-headline font-bold sm:uppercase sm:tracking-widest sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Wind Value
                </span>
                <div className="sm:mb-1">
                  <StarRating score={windValueScore.stars} size="md" />
                </div>
              </div>
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="text-lg sm:text-xl font-headline font-bold text-primary tabular-nums">
                  {windValueScore.stars.toFixed(1)}
                </span>
                <span className="hidden sm:inline text-[10px] text-on-surface-variant">/ 5</span>
              </div>
            </div>
            <span className="text-[10px] text-on-surface-variant block mt-1 sm:mt-0">
              {ridePct}%
              {priceAmount != null
                ? ` ÷ ${formatCurrencyAmount(priceAmount, priceCurrency)}`
                : " · wind only"}
            </span>
            <div className="flex items-baseline justify-end mt-1 sm:mt-0">
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                Go to spot
                <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                  arrow_forward
                </span>
              </span>
            </div>
          </Link>

          {/* Zone 2 — WIND. 5 air icons on top, filled to the riding-time
              tier (Math.ceil(pct/20) so 81%→5, 80%→4, 21%→2). Riding time
              is the headline metric here; raw kts are the detail line. */}
          <Link
            href={windHref}
            className={`spotlight-hover rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windOnly"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-[10px] text-on-surface sm:text-on-surface-variant font-headline font-bold sm:uppercase sm:tracking-widest sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Wind
                </span>
                <div className="sm:mb-1">
                  <RidingTimeIcons pct={ridePct} />
                </div>
              </div>
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="text-lg sm:text-xl font-headline font-bold tabular-nums">
                  {ridePct}%
                </span>
                <span className="hidden sm:inline text-[10px] text-on-surface-variant">riding time</span>
              </div>
            </div>
            <span className="text-[10px] text-on-surface-variant block mt-1 sm:mt-0">
              {Math.round(ranked.avgWindSpeedKts)}–{Math.round(ranked.peakWindSpeedKts)} kts
              {windDir ? ` · ${windDir}` : ""}
              {flag ? ` ${flag}` : ""}
            </span>
            <div className="flex items-baseline justify-end mt-1 sm:mt-0">
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                Check wind
                <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                  arrow_forward
                </span>
              </span>
            </div>
          </Link>

          {/* Zone 3 — FLIGHT. 3 dollar signs on top, count = price tier.
              Cheap (steal/deal) reads as 1 $, normal/no-data as 3. Price
              and route move to the detail line, so the symbol is the
              first thing the eye lands on. */}
          <Link
            href={flightHref}
            className={`spotlight-hover rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "bestPrice"
                ? "bg-tertiary/10 border-tertiary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            } ${
              deal.tier === "steal"
                ? "!border-error/80"
                : deal.tier === "deal"
                  ? "!border-primary/80"
                  : ""
            }`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-[10px] text-on-surface sm:text-on-surface-variant font-headline font-bold sm:uppercase sm:tracking-widest sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Flight
                </span>
                <div className="sm:mb-1">
                  <PriceTierIcons tier={deal.tier} hasPrice={!!price} />
                </div>
              </div>
              {origin && (
                <div className="flex items-baseline gap-1 shrink-0 sm:hidden">
                  <span className="text-lg font-headline font-bold tabular-nums">
                    {price && priceAmount != null
                      ? formatCurrencyAmount(priceAmount, priceCurrency)
                      : loading
                        ? "…"
                        : "—"}
                  </span>
                  {deal.tier !== "normal" && deal.discountPct > 0 && (
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        deal.tier === "steal" ? "text-error" : "text-primary"
                      }`}
                    >
                      -{deal.discountPct}%
                    </span>
                  )}
                </div>
              )}
            </div>
            {origin ? (
              <>
                {/* Desktop: large price + city pair. Mobile gets the price
                    inline above; this block stays hidden on mobile. */}
                <div className="hidden sm:flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-headline font-bold">
                      {price && priceAmount != null
                        ? formatCurrencyAmount(priceAmount, priceCurrency)
                        : loading
                          ? "…"
                          : "—"}
                    </span>
                    {deal.tier !== "normal" && deal.discountPct > 0 && (
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          deal.tier === "steal" ? "text-error" : "text-primary"
                        }`}
                      >
                        -{deal.discountPct}%
                      </span>
                    )}
                  </div>
                  <span className="text-lg font-headline font-bold text-on-surface leading-none truncate min-w-0">
                    {getAirportByIata(origin)?.city ?? origin} → {ranked.spot.closestCity ?? ranked.spot.name}
                  </span>
                </div>
                <div className="text-on-surface-variant leading-tight tabular-nums text-[10px] sm:text-[9px] mt-1 sm:mt-0 sm:text-right flex items-center gap-1.5 sm:justify-end flex-wrap">
                  <span>
                    {origin} → {ranked.spot.nearestAirport} · {tripDays}n
                  </span>
                  {price && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-primary/15 border border-primary/40 text-[9px] font-bold uppercase tracking-widest text-primary leading-none">
                      {price.isRoundTrip ? "Round-trip" : "One-way"}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <span className="text-[10px] text-on-surface-variant block mt-1 sm:mt-0">
                Enter airport · {tripDays} nights
              </span>
            )}
            {/* Date range and Check Flight CTA share the same row so the CTA
                doesn't add card height. CTA collapses gracefully when there
                are no dates yet (origin chosen but flex date mode). */}
            {(dateRange || origin) && (
              <div className="flex items-baseline justify-between gap-2 mt-1 sm:mt-0">
                {dateRange ? (
                  <span className="text-[10px] text-on-surface-variant truncate">
                    {dateRange}
                  </span>
                ) : (
                  <span />
                )}
                {origin && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                    Check flight
                    <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                      arrow_forward
                    </span>
                  </span>
                )}
              </div>
            )}
            {ranked.spot.transfer && (
              <div className="mt-1.5 flex justify-start sm:justify-end">
                <TransferBadge transfer={ranked.spot.transfer} />
              </div>
            )}
          </Link>
        </div>
      </div>
    </div>
  );
}

// ── Visual primitives ─────────────────────────────────────────────────
// Lightweight, card-local components that render the symbol bars on top
// of each card. Kept inline here because they're only used by the deal
// card; if a third caller appears, hoist to /components/ui/.

// Five Material `air` icons; first N are filled (primary color), rest
// are dim. Tier mapping is intentionally generous on the ceiling — at
// 81% riding time you get the full 5/5, at 80% you drop to 4/5. Matches
// the partner's mental model: "high-80s+ is max-out wind territory."
function RidingTimeIcons({ pct }: { pct: number }) {
  const filled = Math.max(0, Math.min(5, Math.ceil(pct / 20)));
  return (
    <div
      className="flex items-center gap-0.5"
      aria-label={`${filled} of 5 wind tier`}
      role="img"
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={i}
          className={`material-symbols-outlined text-[12px] sm:text-[18px] leading-none ${
            i < filled ? "text-primary" : "text-on-surface-variant/35"
          }`}
          style={i < filled ? { fontVariationSettings: "'FILL' 1" } : undefined}
        >
          air
        </span>
      ))}
    </div>
  );
}

// Five $ glyphs; the fewer lit, the cheaper the ticket relative to the
// route's historical median. Bar always renders 5 positions so the
// "headroom" reads at a glance — a 3/5 ticket is mid-range with two
// dim signs showing how expensive it could still go. Maps from
// classifyDeal() tiers:
//   steal  → $····    (1 lit, error-red, "rare deal")
//   deal   → $$···    (2 lit, primary)
//   good   → $$$··    (3 lit, primary)
//   normal → $$$$·    (4 lit, muted — regular price)
//   none   → 3 dim signs (price unknown, neutral default)
function PriceTierIcons({
  tier,
  hasPrice,
}: {
  tier: "steal" | "deal" | "good" | "normal";
  hasPrice: boolean;
}) {
  // No price yet → 3 of 5 dim placeholders so the layout doesn't jump
  // when the live price resolves and the indicator fills in. $ uses a
  // character-glyph that renders narrower than Material icons, so it's
  // sized one step up to look optically equal to the air/star rows.
  if (!hasPrice) {
    return (
      <div className="flex items-center gap-0.5 font-headline font-bold text-lg sm:text-xl leading-none">
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className="text-on-surface-variant/35">$</span>
        ))}
      </div>
    );
  }
  const lit =
    tier === "steal" ? 1 : tier === "deal" ? 2 : tier === "good" ? 3 : 4;
  // "Steal" gets error-red so it screams "rare deal"; deal+good ride the
  // primary brand colour; normal stays muted so a regular price doesn't
  // shout louder than the cheap ones.
  const litColor =
    tier === "steal"
      ? "text-error"
      : tier === "deal"
        ? "text-primary"
        : tier === "good"
          ? "text-primary/70"
          : "text-on-surface-variant/60";
  return (
    <div className="flex items-center gap-0.5 font-headline font-bold text-lg sm:text-xl leading-none">
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={i}
          className={i < lit ? litColor : "text-on-surface-variant/35"}
        >
          $
        </span>
      ))}
    </div>
  );
}

// Muted pill under the price showing the local leg from the commercial hub
// (e.g. `+1h ferry`, `+9h drive`). Only renders when the spot has a `transfer`
// field set — most spots don't. Visual style mirrors the round-trip pill above
// it (rounded-full, primary tint) but tones down to neutral on-surface-variant
// since it's secondary context, not a deal signal.
function TransferBadge({ transfer }: { transfer: NonNullable<RankedSpot["spot"]["transfer"]> }) {
  const label = formatTransferLabel(transfer);
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-dim/60 border border-outline-variant/40 text-[9px] font-bold uppercase tracking-widest text-on-surface-variant leading-none whitespace-nowrap"
      title={
        transfer.notes
          ? `From ${transfer.fromAirport}: ${transfer.notes}`
          : `From ${transfer.fromAirport}`
      }
    >
      <span className="material-symbols-outlined text-[10px] leading-none">
        {transfer.mode === "ferry" || transfer.mode === "boat"
          ? "directions_boat"
          : transfer.mode === "small-plane"
            ? "flight"
            : transfer.mode === "shuttle"
              ? "directions_bus"
              : "directions_car"}
      </span>
      {label}
      {transfer.approxCostUsd != null && (
        <span className="opacity-70">·~${transfer.approxCostUsd}</span>
      )}
    </span>
  );
}
