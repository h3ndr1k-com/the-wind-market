import type { Metadata } from "next";
import { CommunityClient } from "./CommunityClient";

export const metadata: Metadata = {
  title: "Community",
  description:
    "Kite, wing, and windsurf trip reports, spot conditions, and travel tips from The Wind Market community.",
  alternates: { canonical: "/community" },
};

export default function CommunityPage() {
  return <CommunityClient />;
}
