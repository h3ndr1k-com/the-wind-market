import type { Metadata } from "next";
import { Suspense } from "react";
import { FlightsClient } from "./FlightsClient";

// Flight deep-link / quote page: origin/destination/date params create thin
// URL variants that overlap /deals and /spots/{id}. Noindex + base canonical.
export const metadata: Metadata = {
  title: "Flights",
  description: "Flight options for your kite trip.",
  robots: { index: false, follow: true },
  alternates: { canonical: "/flights" },
};

export default function FlightsPage() {
  return (
    <Suspense>
      <FlightsClient />
    </Suspense>
  );
}
