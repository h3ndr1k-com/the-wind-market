"use client";

import { MockHotel } from "@/types";
import { Card } from "@/components/ui/card";

interface HotelCardProps {
  hotel: MockHotel;
}

export function HotelCard({ hotel }: HotelCardProps) {
  return (
    <Card hover={false} className="p-5 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-on-surface truncate">{hotel.name}</h3>
          <p className="text-xs text-on-surface-variant mt-0.5">
            {hotel.distanceToSpotKm} km from nearest spot
          </p>
        </div>
        <span className="shrink-0 text-sm font-bold text-kite-600 bg-kite-50 px-2 py-0.5 rounded-lg">
          {hotel.priceRange}
        </span>
      </div>

      {/* Rating */}
      <div className="flex items-center gap-1.5">
        <div className="flex gap-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <svg
              key={i}
              className={`w-3.5 h-3.5 ${
                i < Math.floor(hotel.rating) ? "text-amber-400" : "text-slate-200"
              }`}
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
          ))}
        </div>
        <span className="text-xs font-medium text-on-surface-variant">{hotel.rating}</span>
        <span className="text-xs text-on-surface-variant">({hotel.reviewCount} reviews)</span>
      </div>

      {/* Price */}
      <p className="text-lg font-bold text-on-surface">
        ${hotel.pricePerNightUsd}
        <span className="text-xs font-normal text-on-surface-variant"> / night</span>
      </p>

      {/* Amenities */}
      <div className="flex flex-wrap gap-1.5">
        {hotel.amenities.slice(0, 4).map((amenity) => (
          <span
            key={amenity}
            className="text-xs bg-surface-container text-on-surface-variant px-2 py-0.5 rounded-full"
          >
            {amenity}
          </span>
        ))}
      </div>

      {/* Book button placeholder */}
      <button
        disabled
        className="mt-auto w-full py-2 rounded-lg bg-surface-container text-sm font-medium text-on-surface-variant cursor-not-allowed"
      >
        Book — coming soon
      </button>
    </Card>
  );
}
