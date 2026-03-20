import { Suspense } from "react";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";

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
