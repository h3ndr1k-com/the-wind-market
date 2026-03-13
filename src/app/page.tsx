import { getAllSpots } from "@/lib/spots-db";
import { HomeClient } from "./HomeClient";

export default async function HomePage() {
  const spots = await getAllSpots();
  return <HomeClient spots={spots} />;
}
