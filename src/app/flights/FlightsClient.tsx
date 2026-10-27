"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { useCheapestFlightPrice } from "@/hooks/useCheapestFlightPrice";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { KITE_SPOTS } from "@/lib/spots-data";
import { countryToFlag } from "@/lib/country-flag";
import { airportCityLabel } from "@/lib/airports";
import {
  buildBookingUrl,
  buildGoogleFlightsUrl,
  isAllowedBookingUrl,
} from "@/lib/booking-links";
import {
  formatViaAirportLabel,
  pricingAirportsForSpot,
  spotAirportDistanceKm,
} from "@/lib/spot-airports";
import { formatCurrencyAmount } from "@/lib/currencies";
import type { FlightPrice } from "@/types";

function formatDuration(min: number | undefined): string | null {
  if (!min || min <= 0) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatTime(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso + (iso.length === 10 ? "T12:00:00" : ""));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function FlightsClient() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const origin = (searchParams.get("origin") || "").toUpperCase();
  const destination = (searchParams.get("destination") || "").toUpperCase();
  const depart = searchParams.get("depart") || "";
  const returnDate = searchParams.get("return") || "";
  const spotId = searchParams.get("spot") || "";
  const maxStops = searchParams.get("max_stops")
    ? Number(searchParams.get("max_stops"))
    : null;

  // Card-handed quote from Find Deals — used only when live re-quote returns empty.
  const quotedFromCard = useMemo((): FlightPrice | null => {
    const amount = searchParams.get("quoted_amount");
    const currency = searchParams.get("quoted_currency");
    if (!amount || !currency) return null;
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    const outStops = searchParams.get("quoted_out_stops");
    const retStops = searchParams.get("quoted_ret_stops");
    const outDur = searchParams.get("quoted_out_dur");
    const retDur = searchParams.get("quoted_ret_dur");
    return {
      amount: String(n),
      currency,
      isRoundTrip: !!returnDate,
      deepLinkUrl: searchParams.get("quoted_link") || "",
      flightOfferId: "",
      lastTicketingDate: null,
      outboundStops: outStops != null ? Number(outStops) : undefined,
      returnStops: retStops != null ? Number(retStops) : undefined,
      outboundDurationMin: outDur != null ? Number(outDur) : undefined,
      returnDurationMin: retDur != null ? Number(retDur) : undefined,
      carrier: searchParams.get("quoted_carrier") || undefined,
      liveDegraded: true,
    };
  }, [searchParams, returnDate]);

  const spot = useMemo(
    () => (spotId ? KITE_SPOTS.find((s) => s.id === spotId) : undefined),
    [spotId],
  );

  // Price nearest + altAirports on Check flight; take the cheapest.
  const altAirports = useMemo(() => {
    if (!spot) return destination ? [destination] : [];
    const set = new Set(pricingAirportsForSpot(spot));
    if (destination) set.add(destination);
    return [...set];
  }, [spot, destination]);

  const multiAirport = altAirports.length > 1;
  const single = useFlightPrice({
    origin: multiAirport ? null : origin || null,
    destination,
    depart: depart || null,
    returnDate: returnDate || null,
    maxStops,
    live: true,
  });
  const multi = useCheapestFlightPrice({
    origin: multiAirport ? origin || null : null,
    airports: altAirports,
    depart: depart || null,
    returnDate: returnDate || null,
    maxStops,
    live: true,
  });

  const livePrice = multiAirport ? multi.price : single.price;
  const loading = multiAirport ? multi.loading : single.loading;
  const error = multiAirport ? multi.error : single.error;
  const pricedAirport =
    (multiAirport ? multi.airport : destination) || destination;

  // Prefer live / server-degraded; otherwise keep the Find Deals card fare so
  // Check flight never blanks a price we already displayed.
  const price = livePrice ?? quotedFromCard;
  const awaitingLiveUpgrade = loading && !!quotedFromCard && !livePrice;

  const nearest = spot?.nearestAirport?.toUpperCase() ?? "";
  const viaLabel =
    spot &&
    pricedAirport &&
    nearest &&
    pricedAirport.toUpperCase() !== nearest
      ? formatViaAirportLabel(
          pricedAirport,
          spotAirportDistanceKm(spot, pricedAirport),
        )
      : null;

  const totalAmount = price ? Math.round(parseFloat(price.amount)) : null;
  const stopWord = (n: number) => `${n} stop${n === 1 ? "" : "s"}`;
  const outboundStopsLabel =
    price?.outboundStops === 0
      ? "Nonstop"
      : price?.outboundStops != null
        ? stopWord(price.outboundStops)
        : null;
  const returnStopsLabel =
    price?.returnStops === 0
      ? "Nonstop"
      : price?.returnStops != null
        ? stopWord(price.returnStops)
        : null;
  const durationLabel = formatDuration(price?.outboundDurationMin);
  const departTime = formatTime(price?.outboundDepartTime);
  const arrivalTime = formatTime(price?.outboundArrivalTime);
  const returnDurationLabel = formatDuration(price?.returnDurationMin);
  const returnDepartTimeLabel = formatTime(price?.returnDepartTime);
  const returnArrivalTimeLabel = formatTime(price?.returnArrivalTime);
  const departDayLabel = formatDate(depart);
  const returnDayLabel = formatDate(returnDate);

  const isSafeBooking = isAllowedBookingUrl(price?.deepLinkUrl);

  const skyscannerHref =
    origin && destination && depart
      ? buildBookingUrl({
          origin,
          destination,
          depart,
          returnDate: returnDate || null,
          maxStops,
          currency: price?.currency,
        })
      : null;
  const googleFlightsHref =
    origin && destination
      ? buildGoogleFlightsUrl({
          origin,
          destination,
          depart: depart || null,
          returnDate: returnDate || null,
          currency: price?.currency,
        })
      : null;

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
            <span className="text-primary italic">
              {airportCityLabel(origin || null)}
            </span>
            <span className="mx-3 text-outline">→</span>
            <span className="text-primary italic">
              {airportCityLabel(pricedAirport || destination || null)}
            </span>
          </h1>

          {origin && (pricedAirport || destination) && (
            <p className="text-xs text-on-surface-variant uppercase tracking-widest mb-2 font-mono">
              {origin} → {pricedAirport || destination}
            </p>
          )}

          {viaLabel && (
            <p className="text-sm text-on-surface-variant mb-2">{viaLabel}</p>
          )}

          {spot && (
            <p className="text-on-surface text-lg mb-1">
              {countryToFlag(spot.country)} {spot.name}, {spot.country}
            </p>
          )}

          <div className="flex items-center gap-2 mb-8">
            <span className="text-sm text-on-surface-variant">
              {departDayLabel ?? depart}
              {returnDayLabel && (
                <>
                  <span className="mx-2">·</span>
                  Return {returnDayLabel}
                </>
              )}
            </span>
            {/* Trip-type pill — makes round-trip vs one-way readable at a
                glance, before the user has to scan the price label below. */}
            {price && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary/15 border border-primary/40 text-[10px] font-bold uppercase tracking-widest text-primary">
                {price.isRoundTrip ? "Round-trip" : "One-way"}
              </span>
            )}
          </div>

          {/* Loading skeleton — only when we have nothing to show yet. */}
          {loading && !price && (
            <div className="bg-surface-container-low rounded-2xl border-2 border-white/25 p-6 space-y-4" aria-live="polite">
              <p className="text-sm font-semibold text-on-surface">
                Checking latest fare…
              </p>
              <div className="space-y-4 animate-pulse">
              <div className="h-8 w-32 bg-surface-container rounded" />
              <div className="h-4 w-48 bg-surface-container rounded" />
              <div className="h-4 w-40 bg-surface-container rounded" />
              </div>
            </div>
          )}

          {/* Error / unavailable. Always offers a Skyscanner deep-link as
              the recovery path — even when our pricing API has nothing,
              Skyscanner aggregates from every other source and is the most
              likely place a real fare still exists. */}
          {!loading && !price && (
            <div className="bg-surface-container-low rounded-2xl border-2 border-white/25 p-8 text-center">
              <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                {error ? "warning" : "flight_class"}
              </span>
              <p className="text-on-surface text-lg mb-2">
                {error
                  ? "Couldn't load live prices for this route."
                  : "No flights found for these dates."}
              </p>
              <p className="text-sm text-on-surface-variant mb-6 max-w-md mx-auto">
                {error
                  ? error === "provider_budget_unavailable" || error === "rate_limited"
                    ? "Live pricing is temporarily rate-limited. The route may still be flyable — try Skyscanner, or go back and open this trip again in a minute."
                    : `Live pricing failed (${error}). The route itself may still be flyable — try Skyscanner for availability.`
                  : "This route might require multiple connections, fly seasonally, or have no scheduled service yet. Skyscanner aggregates from every airline — give it a shot."}
              </p>
              {skyscannerHref && (
                <div className="flex flex-col items-center gap-3">
                  <a
                    href={skyscannerHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-5 py-2.5 text-sm font-bold uppercase tracking-widest shadow-lg hover:-translate-y-0.5 hover:shadow-xl active:translate-y-0 active:scale-[0.98] transition-all"
                  >
                    <span className="material-symbols-outlined text-base">open_in_new</span>
                    Search on Skyscanner
                  </a>
                  {googleFlightsHref && (
                    <a
                      href={googleFlightsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-primary hover:underline"
                    >
                      Or search on Google Flights →
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Loaded flight (live, server-degraded, or card-handed quote). */}
          {price && (
            <>
              {(price.liveDegraded || awaitingLiveUpgrade) && (
                <p className="text-sm text-on-surface-variant mb-4 rounded-xl border border-white/20 bg-surface-container-low px-4 py-3">
                  {awaitingLiveUpgrade
                    ? "Showing the fare from Find Deals while we check for a fresher live quote…"
                    : "Showing the fare from Find Deals — a fresh live quote was not available for these exact dates. Confirm times and price on Skyscanner before booking."}
                </p>
              )}
              <div className="bg-surface-container-low rounded-2xl border-2 border-white/25 overflow-hidden mb-6">
                <div className="h-1 bg-gradient-to-r from-primary to-tertiary opacity-80" />

                <div className="p-6 space-y-6">
                  {/* Headline price */}
                  <div className="flex items-baseline justify-between gap-4 flex-wrap">
                    <div>
                      <span className="text-xs uppercase tracking-widest font-bold text-on-surface-variant block mb-1">
                        {price.isRoundTrip ? "Cheapest Round-Trip" : "Cheapest One-Way"}
                        {price.liveDegraded ? " · cached" : ""}
                      </span>
                      <div className="flex items-baseline gap-2">
                        <span className="text-4xl md:text-5xl font-headline font-bold text-primary">
                          {price.currency} {totalAmount}
                        </span>
                        {price.isMock && (
                          <span
                            className="text-amber-600 dark:text-amber-400 text-xs"
                            title="Demo prices — not real flights."
                          >
                            · demo
                          </span>
                        )}
                      </div>
                      {price.elsewhereFrom && (
                        <p className="mt-2 text-sm text-on-surface-variant">
                          <a
                            href={price.elsewhereFrom.deepLinkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2 hover:text-primary"
                          >
                            seen from{" "}
                            {formatCurrencyAmount(
                              parseFloat(price.elsewhereFrom.amount),
                              price.elsewhereFrom.currency,
                            )}{" "}
                            on other sites
                          </a>
                        </p>
                      )}
                    </div>
                    {price.carrier && (
                      <div className="text-right">
                        <span className="text-xs uppercase tracking-widest font-bold text-on-surface-variant block mb-1">
                          Carrier
                        </span>
                        <span className="text-base font-semibold text-on-surface">
                          {price.carrier}
                          {price.carrierIata && (
                            <span className="text-on-surface-variant ml-2 text-sm">
                              · {price.carrierIata}
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Outbound segment */}
                  <div className="border-t border-white/15 pt-5">
                    <span className="text-xs uppercase tracking-widest font-bold text-on-surface-variant block mb-3">
                      Outbound · {departDayLabel ?? depart}
                    </span>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                          Stops
                        </span>
                        <span
                          className={`text-lg font-bold ${
                            price.outboundStops === 0 ? "text-primary" : "text-on-surface"
                          }`}
                        >
                          {outboundStopsLabel ?? "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                          Duration
                        </span>
                        <span className="text-lg font-bold text-on-surface">
                          {durationLabel ?? "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                          Departs
                        </span>
                        <span className="text-lg font-bold text-on-surface">
                          {departTime ?? "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                          Arrives
                        </span>
                        <span className="text-lg font-bold text-on-surface">
                          {arrivalTime ?? "—"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Return leg — captures the inbound slice's stops + timing
                      (RT offer slices[1], or the split-fallback inbound
                      one-way). Carrier is still finalized at booking: for a
                      split offer the return leg can be a different airline
                      than the outbound, and true round-trips don't extract
                      the inbound marketing_carrier today. */}
                  {price.isRoundTrip && returnDayLabel && (
                    <div className="border-t border-white/15 pt-5">
                      <span className="text-xs uppercase tracking-widest font-bold text-on-surface-variant block mb-3">
                        Return · {returnDayLabel}
                      </span>
                      <div className="grid grid-cols-2 gap-4 mb-3">
                        <div>
                          <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                            Stops
                          </span>
                          <span
                            className={`text-lg font-bold ${
                              price.returnStops === 0 ? "text-primary" : "text-on-surface"
                            }`}
                          >
                            {returnStopsLabel ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                            Duration
                          </span>
                          <span className="text-lg font-bold text-on-surface">
                            {returnDurationLabel ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                            Departs
                          </span>
                          <span className="text-lg font-bold text-on-surface">
                            {returnDepartTimeLabel ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-widest text-on-surface-variant block">
                            Arrives
                          </span>
                          <span className="text-lg font-bold text-on-surface">
                            {returnArrivalTimeLabel ?? "—"}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-on-surface">
                        Round-trip price includes the return leg. Carrier
                        finalized at booking.
                      </p>
                    </div>
                  )}

                  {price.stopsExceedFilter && (
                    <p className="text-xs text-on-surface-variant/70 italic mt-3">
                      No nonstop fare available for this route — showing the
                      cheapest with the fewest stops.
                    </p>
                  )}
                </div>
              </div>

              {/* Book CTAs — Skyscanner primary (market-aware); Google Flights secondary (no captcha). */}
              {(skyscannerHref || isSafeBooking) && (
                <div className="space-y-3">
                  <a
                    href={skyscannerHref ?? price!.deepLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full text-center bg-gradient-to-r from-primary to-primary-container text-on-primary font-bold px-8 py-4 rounded-xl hover:opacity-90 transition-all text-sm uppercase tracking-wider"
                  >
                    Book on Skyscanner →
                  </a>
                  {googleFlightsHref && (
                    <a
                      href={googleFlightsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-center text-sm font-semibold text-primary hover:underline py-1"
                    >
                      Or search on Google Flights →
                    </a>
                  )}
                </div>
              )}

              {spot && (
                <Link
                  href={`/spots/${spot.id}`}
                  className="block text-center mt-4 text-sm text-on-surface-variant hover:text-primary transition-colors"
                >
                  View {spot.name} spot details
                </Link>
              )}
            </>
          )}
        </div>
      </main>

      <Footer />
    </>
  );
}
