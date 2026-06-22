import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";

export const metadata: Metadata = {
  title: "Kite Trip Deals — Best Wind for Your Money",
  description:
    "Live flight prices ranked against wind quality across 450+ kite, wing, and windsurf spots. Find the cheapest trips with the best wind right now.",
  alternates: { canonical: "/deals" },
};

export default async function DealsPage() {
  const spots = await getAllSpots();

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface-dim flex items-center justify-center">
          <span className="text-on-surface-variant">Loading deals...</span>
        </div>
      }
    >
      <DealsClient spots={spots} />
    </Suspense>
  );
}
