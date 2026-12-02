/** Empty-state copy for Check flight. No em dashes. */

/**
 * True while Check flight is showing the deals handoff fare and a live
 * re-quote is still in flight. Used only for a quiet loading indicator.
 */
export function isFlightsPreviewAwaitingLiveUpgrade(opts: {
  loading: boolean;
  hasQuotedHandoff: boolean;
  liveCurrency: string | null | undefined;
  tripCurrency: string;
}): boolean {
  if (!opts.loading || !opts.hasQuotedHandoff) return false;
  if (!opts.liveCurrency) return true;
  return (
    opts.liveCurrency.trim().toUpperCase() !==
    opts.tripCurrency.trim().toUpperCase()
  );
}

/**
 * Transient fare-source / "fresher quote" copy on Check flight.
 * Every branch is null: the deals handoff must not flash a sentence while
 * the live quote loads, and must not swap in a second sentence if it
 * never lands. Quiet spinner / skeleton only.
 */
export function flightsFareSourceStatusCopy(state: {
  awaitingLiveUpgrade: boolean;
  liveDegraded: boolean;
}): string | null {
  if (state.awaitingLiveUpgrade) return null;
  if (state.liveDegraded) return null;
  return null;
}

export function flightsEmptyStateCopy(reason: string | null | undefined): {
  title: string;
  body: string;
} {
  if (reason === "unreliable_quote") {
    return {
      title: "This fare looks unreliable.",
      body: "The only quote we found is far above typical prices for this route, so we are not showing it. Search Skyscanner for the cheapest itinerary, including extra stops.",
    };
  }
  if (reason === "provider_budget_unavailable") {
    return {
      title: "Live prices are temporarily unavailable.",
      body: "We couldn't check live prices just now. The route may still be flyable. Try Skyscanner or check again later.",
    };
  }
  if (reason === "rate_limited") {
    return {
      title: "Flight searches are temporarily limited.",
      body: "Our flight provider is limiting requests for a moment. The route may still be flyable. Try Skyscanner or check again shortly.",
    };
  }
  if (reason && reason !== "no_results") {
    return {
      title: "Couldn't load live prices for this route.",
      body: `Live pricing failed (${reason}). The route itself may still be flyable. Try Skyscanner for availability.`,
    };
  }
  return {
    title: "No flights found for these dates.",
    body: "This route might require multiple connections, fly seasonally, or have no scheduled service yet. Skyscanner aggregates from every airline. Give it a shot.",
  };
}
