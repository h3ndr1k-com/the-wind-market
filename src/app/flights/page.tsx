import { Suspense } from "react";
import { FlightsClient } from "./FlightsClient";
import { TravelpayoutsPixel } from "@/components/seo/travelpayouts-pixel";

export default function FlightsPage() {
  return (
    <>
      <TravelpayoutsPixel />
      <Suspense>
        <FlightsClient />
      </Suspense>
    </>
  );
}
