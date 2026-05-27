import { Metadata } from "next";
import { WelcomeClient } from "./WelcomeClient";
import { safeInternalPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Create your profile — The Wind Market",
  description:
    "Set up your trip profile so we can show you the best wind for your money.",
};

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  return <WelcomeClient from={safeInternalPath(from) ?? undefined} />;
}
