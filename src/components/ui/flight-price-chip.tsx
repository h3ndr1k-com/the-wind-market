"use client";

import React from "react";
import { FlightPrice } from "@/types";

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
  // When set, the chip shows "Find flights on Skyscanner →" instead of "—".
  // The server provides this for routes where Duffel has no inventory and
  // no curated estimate exists — gives users a working path to book.
  unavailableDeepLink?: string | null;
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

    if (isSafeUrl && !noLink) {
      return (
        <a
          href={unavailableDeepLink}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface hover:bg-surface-container-high transition-colors ${className}`}
        >
          <span className="text-primary font-medium">Find flights on Skyscanner →</span>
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

  // Price: "from approx. EUR 210" (+ "· demo" suffix when mock)
  if (status === "price" && price) {
    const displayAmount = Math.round(parseFloat(price.amount));
    const label = `from approx. ${price.currency} ${displayAmount}`;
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

    // Estimate badge — subtle muted "· estimate" suffix when the price came
    // from the curated estimate table (Duffel had no inventory). Tooltip
    // explains it's a manually-anchored "from" price, not a live quote.
    const estimateSuffix = price.isEstimate ? (
      <span
        className="ml-1.5 text-on-surface-variant font-normal"
        title="From-price estimate. Live fares vary — click to check current prices on Skyscanner."
      >
        · estimate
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
          {estimateSuffix}
        </a>
      );
    }

    return (
      <span
        className={`inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 ${sizeClass} text-on-surface ${className}`}
      >
        <span className="text-primary font-medium">{label}</span>
        {mockSuffix}
        {estimateSuffix}
      </span>
    );
  }

  // FAIL-04: status="price" but no price data → render nothing (no gap, no spinner)
  return null;
}
