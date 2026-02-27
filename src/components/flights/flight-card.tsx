"use client";

import { FlightOffer } from "@/types";
import { formatDuration, formatTime, formatPrice, formatStops } from "@/lib/format-flight";

interface FlightCardProps {
  offer: FlightOffer;
  rank?: number;
}

export function FlightCard({ offer, rank }: FlightCardProps) {
  const outDep = offer.outbound.segments[0];
  const outArr = offer.outbound.segments[offer.outbound.segments.length - 1];
  const inDep = offer.inbound.segments[0];
  const inArr = offer.inbound.segments[offer.inbound.segments.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 hover:border-kite-300 hover:shadow-md transition-all">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {rank && (
            <span className="text-xs font-bold text-kite-500">#{rank}</span>
          )}
          <span className="text-sm font-bold text-slate-700">{offer.airline}</span>
          <span className="text-xs text-slate-400">{offer.airline}{outDep.number}</span>
        </div>
        <div className="text-right">
          <span className="text-xl font-bold text-slate-900">
            {formatPrice(offer.price, offer.currency)}
          </span>
          <p className="text-[10px] text-slate-400">round trip</p>
        </div>
      </div>

      {/* Outbound */}
      <div className="flex items-center gap-3 py-2">
        <div className="text-right min-w-[48px]">
          <p className="text-sm font-semibold text-slate-900">{formatTime(outDep.departure.at)}</p>
          <p className="text-[11px] text-slate-400">{outDep.departure.iataCode}</p>
        </div>

        <div className="flex-1 flex flex-col items-center">
          <p className="text-[10px] text-slate-400 mb-1">{formatDuration(offer.outbound.duration)}</p>
          <div className="w-full flex items-center gap-1">
            <div className="h-px flex-1 bg-slate-200" />
            <svg className="w-3 h-3 text-slate-300" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
            <div className="h-px flex-1 bg-slate-200" />
          </div>
          <p className="text-[10px] text-slate-400 mt-1">
            <span className={offer.stops === 0 ? "text-emerald-500 font-medium" : "text-amber-500"}>
              {formatStops(offer.stops)}
            </span>
          </p>
        </div>

        <div className="min-w-[48px]">
          <p className="text-sm font-semibold text-slate-900">{formatTime(outArr.arrival.at)}</p>
          <p className="text-[11px] text-slate-400">{outArr.arrival.iataCode}</p>
        </div>
      </div>

      {/* Inbound */}
      <div className="flex items-center gap-3 py-2 border-t border-slate-100">
        <div className="text-right min-w-[48px]">
          <p className="text-sm font-semibold text-slate-900">{formatTime(inDep.departure.at)}</p>
          <p className="text-[11px] text-slate-400">{inDep.departure.iataCode}</p>
        </div>

        <div className="flex-1 flex flex-col items-center">
          <p className="text-[10px] text-slate-400 mb-1">{formatDuration(offer.inbound.duration)}</p>
          <div className="w-full flex items-center gap-1">
            <div className="h-px flex-1 bg-slate-200" />
            <svg className="w-3 h-3 text-slate-300 rotate-180" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
            <div className="h-px flex-1 bg-slate-200" />
          </div>
          <p className="text-[10px] text-slate-400 mt-1">
            <span className={offer.inbound.segments.length <= 1 ? "text-emerald-500 font-medium" : "text-amber-500"}>
              {formatStops(offer.inbound.segments.length - 1)}
            </span>
          </p>
        </div>

        <div className="min-w-[48px]">
          <p className="text-sm font-semibold text-slate-900">{formatTime(inArr.arrival.at)}</p>
          <p className="text-[11px] text-slate-400">{inArr.arrival.iataCode}</p>
        </div>
      </div>
    </div>
  );
}
