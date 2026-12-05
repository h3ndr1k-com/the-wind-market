import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";
import { flattenPageSearchParams } from "@/lib/url-search-params";
import { FLEX_DATES_ENABLED } from "@/lib/feature-flags";
import { PickDates } from "./PickDates";
import { spotCountLabel } from "@/lib/spot-count";

export const metadata: Metadata = {
  title: "Kite Trip Deals — Best Wind for Your Money",
  description:
    `Live flight prices ranked against wind quality across ${spotCountLabel()} kite, wing, and windsurf spots. Find the cheapest trips with the best wind right now.`,
  alternates: { canonical: "/deals" },
};

// ISR: regenerate the static shell every 30 minutes. Spot list is static
// within a deploy; wind/prices hydrate on the client.
export const revalidate = 1800;

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const pageSearchParams = flattenPageSearchParams(await searchParams);

  // Flexible dates are on hold: without both dates there is nothing to rank,
  // so ask for them instead of guessing a window (and spending Duffel calls).
  if (!FLEX_DATES_ENABLED && (!pageSearchParams.depart || !pageSearchParams.return)) {
    return <PickDates pageSearchParams={pageSearchParams} />;
  }

  const spots = await getAllSpots();

  return <DealsClient spots={spots} pageSearchParams={pageSearchParams} />;
}
