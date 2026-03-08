/**
 * Batch flight price fetcher.
 * Fetches cheapest flight prices for multiple spots in parallel,
 * with concurrency limiting to avoid overwhelming the API.
 */

interface FlightPriceResult {
  spotId: string;
  destination: string;
  price: number | undefined;
  currency: string;
}

const MAX_CONCURRENT = 4;

/**
 * Fetch cheapest flight price for a list of spots in parallel batches.
 */
export async function fetchFlightPrices(
  origin: string,
  destinations: { spotId: string; airportCode: string }[],
  departureDate: string,
  returnDate: string
): Promise<FlightPriceResult[]> {
  const results: FlightPriceResult[] = [];

  // Process in batches of MAX_CONCURRENT
  for (let i = 0; i < destinations.length; i += MAX_CONCURRENT) {
    const batch = destinations.slice(i, i + MAX_CONCURRENT);

    const batchResults = await Promise.allSettled(
      batch.map(async ({ spotId, airportCode }) => {
        const params = new URLSearchParams({
          origin,
          destination: airportCode,
          departureDate,
          returnDate,
        });

        const res = await fetch(`/api/flights?${params}`);
        if (!res.ok) {
          return { spotId, destination: airportCode, price: undefined, currency: "EUR" };
        }

        const data = await res.json();
        const offers = data.offers || [];
        if (offers.length === 0) {
          return { spotId, destination: airportCode, price: undefined, currency: "EUR" };
        }

        // Find cheapest offer
        const cheapest = offers.reduce(
          (min: { price: number; currency: string }, o: { price: number; currency: string }) =>
            o.price < min.price ? o : min,
          offers[0]
        );

        return {
          spotId,
          destination: airportCode,
          price: cheapest.price,
          currency: cheapest.currency || "EUR",
        };
      })
    );

    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        results.push(result.value);
      }
    }

    // Small delay between batches to be nice to the API
    if (i + MAX_CONCURRENT < destinations.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  return results;
}
