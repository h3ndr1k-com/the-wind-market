import { redirect } from "next/navigation";

// Legacy /explore URL — homepage is the discovery entry; /deals is Find Deals.
export default function ExplorePage() {
  redirect("/");
}
