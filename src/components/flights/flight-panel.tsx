"use client";

import { useState } from "react";
import { FlightOffer } from "@/types";
import { FlightCard } from "./flight-card";
import { formatPrice } from "@/lib/format-flight";

interface FlightPanelProps {
  offers: FlightOffer[];
  loading: boolean;
  error: string | null;
  isMock: boolean;
  spotName: string;
  origin: string;
  destination: string;
}

type SortMode = "price" | "duration" | "stops";

export function FlightPanel({
  offers,
  loading,
  error,
  isMock,
  spotName,
  origin,
  destination,
}: FlightPanelProps) {
  const [sortBy, setSortBy] = useState<SortMode>("price");
  const [showAll, setShowAll] = useState(false);

  const sorted = [...offers].sort((a, b) => {
    switch (sortBy) {
      case "price":
        return a.price - b.price;
      case "stops":
        return a.stops - b.stops;
      case "duration":
        return a.outbound.duration.localeCompare(b.outbound.duration);
      default:
        return 0;
    }
  });

  const displayed = showAll ? sorted : sorted.slice(0, 3);
  const cheapest = offers.length > 0 ? Math.min(...offers.map((o) => o.price)) : 0;

  if (loading) {
    return (
      <div className="mt-6 rounded-xl border border-slate-200 p-6">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-kite-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-500">Searching flights to {spotName}...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (offers.length === 0) return null;

  return (
    <div className="mt-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">
            Flights to {spotName}
          </h3>
          <p className="text-xs text-slate-400">
            {origin} → {destination}
            {cheapest > 0 && (
              <> · from <span className="font-semibold text-kite-600">{formatPrice(cheapest, offers[0].currency)}</span></>
            )}
          </p>
        </div>

        {/* Sort controls */}
        <div className="flex gap-1">
          {(["price", "duration", "stops"] as SortMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setSortBy(mode)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                sortBy === mode
                  ? "bg-kite-500 text-white"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-200"
              }`}
            >
              {mode === "price" ? "Price" : mode === "duration" ? "Duration" : "Stops"}
            </button>
          ))}
        </div>
      </div>

      {/* Mock data notice */}
      {isMock && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2">
          <svg className="w-3.5 h-3.5 text-blue-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-[11px] text-blue-600">
            Showing estimated prices. Connect Amadeus API keys for live flight data.
          </p>
        </div>
      )}

      {/* Flight cards */}
      <div className="space-y-2">
        {displayed.map((offer, i) => (
          <FlightCard key={offer.id} offer={offer} rank={i + 1} />
        ))}
      </div>

      {!showAll && sorted.length > 3 && (
        <button
          onClick={() => setShowAll(true)}
          className="w-full mt-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-500 hover:border-kite-400 hover:text-kite-600 transition-colors"
        >
          Show all {sorted.length} flights
        </button>
      )}
    </div>
  );
}
