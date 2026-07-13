import { Suspense } from "react";
import { FlightsClient } from "./FlightsClient";

export default function FlightsPage() {
  return (
    <Suspense>
      <FlightsClient />
    </Suspense>
  );
}
