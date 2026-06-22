import { Suspense } from "react";
import type { Metadata } from "next";
import { SpotsListClient } from "./SpotsListClient";

export const metadata: Metadata = {
  title: "All Kite Spots — 450+ Wind Destinations",
  description:
    "Browse 450+ kite, wing, and windsurf spots worldwide. Compare wind seasons, conditions, and travel costs to find your next trip.",
  alternates: { canonical: "/spots" },
};

export default function SpotsIndexPage() {
  return (
    <Suspense>
      <SpotsListClient />
    </Suspense>
  );
}
