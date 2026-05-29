import { Suspense } from "react";
import { WindClient } from "./WindClient";

export default function WindPage() {
  return (
    <Suspense>
      <WindClient />
    </Suspense>
  );
}
