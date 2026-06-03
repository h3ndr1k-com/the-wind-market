import { Suspense } from "react";
import { SpotsListClient } from "./SpotsListClient";

export default function SpotsIndexPage() {
  return (
    <Suspense>
      <SpotsListClient />
    </Suspense>
  );
}
