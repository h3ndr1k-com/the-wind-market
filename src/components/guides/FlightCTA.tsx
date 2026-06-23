"use client";

import { buildSkyscannerUrl } from "@/lib/affiliate-links";

interface FlightCTAProps {
  from: string;
  to: string;
}

function plusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function FlightCTA({ from, to }: FlightCTAProps) {
  const depart = plusDays(60);
  const ret = plusDays(67);
  const url = buildSkyscannerUrl(from, to, depart, ret);
  return (
    <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5">
      <div className="text-sm font-medium text-on-surface">
        Check flights {from.toUpperCase()} → {to.toUpperCase()}
      </div>
      <div className="mt-1 text-xs text-on-surface-variant">
        Sample dates 60 days out. Adjust on Skyscanner.
      </div>
      <a
        href={url}
        target="_blank"
        rel="nofollow noopener"
        className="mt-3 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary no-underline transition hover:opacity-90"
      >
        Search flights →
      </a>
    </div>
  );
}
