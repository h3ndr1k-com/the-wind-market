import type { Metadata } from "next";
import { Suspense } from "react";
import { WindClient } from "./WindClient";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

// Tool / deep-link page: query params (spot, dates, origin) create many URL
// variants that overlap /spots/{id}. Keep them out of the index and declare a
// single base canonical so GSC does not report "Duplicate without user-selected canonical".
export const metadata: Metadata = {
  title: "Wind forecast",
  description: "Spot wind forecast for your trip dates.",
  robots: { index: false, follow: true },
  alternates: { canonical: "/wind" },
};

function WindShell() {
  return (
    <>
      <TopNav />
      <main className="pt-20 pb-16 min-h-screen">
        <div className="px-6 md:px-12 py-8 max-w-3xl mx-auto">
          <div className="h-4 w-24 bg-surface-container/40 rounded mb-6" />
          <div className="h-10 w-72 max-w-full bg-surface-container/50 rounded mb-8" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-[76px] rounded-xl border border-white/15 bg-surface-container-low"
              />
            ))}
          </div>
          <div className="min-h-[420px] bg-surface-container-low rounded-2xl border-2 border-white/15 mb-10" />
          <div className="min-h-[280px] bg-surface-container-low/60 rounded-2xl border border-white/10" />
        </div>
      </main>
      <Footer />
    </>
  );
}

export default function WindPage() {
  return (
    <Suspense fallback={<WindShell />}>
      <WindClient />
    </Suspense>
  );
}
