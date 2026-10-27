/** Empty-state copy for Check flight. No em dashes. */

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
  if (
    reason === "provider_budget_unavailable" ||
    reason === "rate_limited"
  ) {
    return {
      title: "Couldn't load live prices for this route.",
      body: "Live pricing is temporarily rate-limited. The route may still be flyable. Try Skyscanner, or go back and open this trip again in a minute.",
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
