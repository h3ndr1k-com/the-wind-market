import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";
import { flattenPageSearchParams } from "@/lib/url-search-params";

export const metadata: Metadata = {
  title: "Kite Trip Deals — Best Wind for Your Money",
  description:
    "Live flight prices ranked against wind quality across 450+ kite, wing, and windsurf spots. Find the cheapest trips with the best wind right now.",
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
  const spots = await getAllSpots();
  const pageSearchParams = flattenPageSearchParams(await searchParams);

  return <DealsClient spots={spots} pageSearchParams={pageSearchParams} />;
}
