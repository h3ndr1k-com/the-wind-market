import type { Metadata } from "next";
import { SpotsListClient } from "./SpotsListClient";
import {
  buildSpotsList,
  parseSpotsListSearchParams,
  spotsListIndexing,
} from "@/lib/spots-list-page";
import { flattenPageSearchParams } from "@/lib/url-search-params";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  return {
    title: "All Kite Spots — 450+ Wind Destinations",
    description:
      "Browse 450+ kite, wing, and windsurf spots worldwide. Compare wind seasons, conditions, and travel costs to find your next trip.",
    ...spotsListIndexing(flattenPageSearchParams(await searchParams)),
  };
}

export default async function SpotsIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flat = flattenPageSearchParams(await searchParams);
  const listParams = parseSpotsListSearchParams(flat);
  // Default sport for SSR/crawlers; client re-ranks when the user toggles sport.
  const initialSpots = buildSpotsList(listParams, "kite");

  return (
    <SpotsListClient
      listParams={listParams}
      initialSpots={initialSpots}
      rawQuery={flat.q}
    />
  );
}
