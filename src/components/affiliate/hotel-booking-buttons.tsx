"use client";

import { buildAgodaUrl, buildBookingUrl, buildHostelworldUrl } from "@/lib/affiliate-links";

interface HotelBookingButtonsProps {
  // Free-form search string the provider site will resolve to an area
  // (e.g. "Tarifa, Spain" or "Bali, Indonesia"). Country suffix helps
  // disambiguation — a "Sal" search without "Cape Verde" lands on the
  // wrong continent.
  searchQuery: string;
  departStr?: string | null;
  returnStr?: string | null;
  // Section heading; defaults to "Where to stay".
  title?: string;
}

export function HotelBookingButtons({
  searchQuery,
  departStr = null,
  returnStr = null,
  title = "Where to stay",
}: HotelBookingButtonsProps) {
  const providers: Array<{ name: string; icon: string; href: string }> = [
    { name: "Booking.com", icon: "hotel", href: buildBookingUrl(searchQuery, departStr, returnStr) },
    { name: "Agoda", icon: "apartment", href: buildAgodaUrl(searchQuery, departStr, returnStr) },
    { name: "Hostelworld", icon: "groups", href: buildHostelworldUrl(searchQuery, departStr, returnStr) },
  ];

  return (
    <div className="mt-6 pt-6 border-t border-outline-variant/15">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-headline text-lg font-bold uppercase tracking-widest text-on-surface-variant">
          {title}
        </h3>
        <span className="text-[11px] text-on-surface-variant/60">
          {departStr && returnStr
            ? `Pre-filled for ${departStr} → ${returnStr}`
            : "Pick your own dates"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {providers.map((p) => (
          <a
            key={p.name}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="group/hotel inline-flex flex-col md:flex-row items-center justify-center gap-1 md:gap-2 px-2 md:px-4 py-3 rounded-xl bg-primary/15 text-primary border border-primary/25 font-bold text-[11px] md:text-sm uppercase tracking-tight md:tracking-wider text-center transition-all hover:bg-tertiary hover:text-on-tertiary hover:border-tertiary hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]"
          >
            <span className="material-symbols-outlined text-lg md:text-base">{p.icon}</span>
            <span className="leading-tight">{p.name}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
