import { Suspense } from "react";
import { getAllSpots } from "@/lib/spots-db";
import { HomeClient } from "./HomeClient";

export default async function HomePage() {
  const spots = await getAllSpots();
  return (
    <Suspense>
      <HomeClient spots={spots} />
    </Suspense>
  );
}
