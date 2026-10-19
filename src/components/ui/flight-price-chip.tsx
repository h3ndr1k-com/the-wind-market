"use client";

import React from "react";
import { FlightPrice } from "@/types";
import { formatCurrencyAmount } from "@/lib/currencies";

type ChipStatus = "loading" | "unavailable" | "price";

interface FlightPriceChipProps {
  status: ChipStatus;
  price?: FlightPrice | null;
  size?: "sm" | "md";
  className?: string;
  // When true, render the price as a plain span instead of an anchor.
  // Use when the chip is rendered inside an outer link (nested anchors are
  // invalid HTML and break click routing).
  noLink?: boolean;
  // Skyscanner deep-link to render as a CTA in the unavailable state.
  // When set, the chip shows "Book on Skyscanner →" instead of "—".
  // The server provides this for routes where Duffel has no inventory and
  // no curated estimate exists — gives users a working path to book.
  unavailableDeepLink?: string | null;
  // Distance-calibrated modeled fare (USD) for the unavailable state. When
  // set, the chip shows "≈ $X est." (linked to Skyscanner when a safe deep-link
  // is present) instead of the bare CTA/em-dash. Never a bookable quote.
  estimateUsd?: number | null;
}

const ALLOWED_DOMAINS = [
  "https://www.skyscanner.net",
];

export function FlightPriceChip({
  status,
  price,
  size = "sm",
  className = "",
  noLink = false,
  unavailableDeepLink = null,
  estimateUsd = null,
}: FlightPriceChipProps): React.ReactElement | null {
  // Loading: skeleton pill with animate-pulse, no text
  if (status === "loading") {
    return (
      <div
        className={`animate-pulse rounded-full bg-surface-container-high ${
          size === "sm" ? "h-4 w-20" : "h-5 w-28"
        } ${className}`}
      />
    );
  }

  // Unavailable: prefer a Skyscanner CTA when the server gave us a deep-link.
  // Falls back to a muted em-dash pill if no link is available (api_error,
  // missing IATA, etc) — same as before.
  if (status === "unavailable") {
    const sizeClass = size === "sm" ? "text-xs" : "text-sm";
    const isSafeUrl =
      unavailableDeepLink &&
      ALLOWED_DOMAINS.some((d) => unavailableDeepLink.startsWith(d));

    // Modeled fallback fare. It is a planning signal, not a live quote.
    // Amounts are USD from the estimate model; label keeps an explicit US$
    // so CAD/AUD viewers don't read a bare "$" as their local currency.
    if (estimateUsd != null) {
      const label = `estimated from ${formatCurrencyAmount(Math.round(estimateUsd), "USD")}`;
      if (isSafeUrl && !noLink) {
        return (
          <a
            href={unavailableDeepLink}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface hover:bg-surface-container-high transition-colors ${className}`}
          >
            <span className="text-primary font-medium">{label}</span>
          </a>
        );
      }
      return (
        <span
          className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface ${className}`}
        >
          <span className="text-primary font-medium">{label}</span>
        </span>
      );
    }

    if (isSafeUrl && !noLink) {
      return (
        <a
          href={unavailableDeepLink}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface hover:bg-surface-container-high transition-colors ${className}`}
        >
          <span className="text-primary font-medium">Book on Skyscanner →</span>
        </a>
      );
    }

    return (
      <span
        className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface-variant ${className}`}
      >
        —
      </span>
    );
  }

  // Price: "from approx. €210" (+ "· demo" suffix when mock)
  if (status === "price" && price) {
    const displayAmount = Math.round(parseFloat(price.amount));
    const label = `from approx. ${formatCurrencyAmount(displayAmount, price.currency)}`;
    const sizeClass = size === "sm" ? "text-xs" : "text-sm";

    // LAUNCH-03: mock price badge — subtle amber "· demo" suffix when API returned mock data
    const mockSuffix = price.isMock ? (
      <span
        className="ml-1.5 text-amber-600 dark:text-amber-400 font-normal"
        title="Demo prices — not real flights. Configure DUFFEL_ACCESS_TOKEN for live data."
      >
        · demo
      </span>
    ) : null;

    // Validate deep link URL before rendering as href (T-2.2-03)
    const isSafeUrl =
      price.deepLinkUrl &&
      ALLOWED_DOMAINS.some((d) => price.deepLinkUrl.startsWith(d));

    if (isSafeUrl && !noLink) {
      return (
        <a
          href={price.deepLinkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface hover:bg-surface-container-high transition-colors ${className}`}
        >
          <span className="text-primary font-medium">{label}</span>
          {mockSuffix}
        </a>
      );
    }

    return (
      <span
        className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface ${className}`}
      >
        <span className="text-primary font-medium">{label}</span>
        {mockSuffix}
      </span>
    );
  }

  // FAIL-04: status="price" but no price data → render nothing (no gap, no spinner)
  return null;
}
