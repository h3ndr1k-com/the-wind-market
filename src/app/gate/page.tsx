import type { Metadata } from "next";
import { GateClient } from "./GateClient";

export const metadata: Metadata = {
  title: "The Wind Market — Private Beta",
  robots: { index: false, follow: false },
};

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const params = await searchParams;
  const rawFrom = params.from ?? "/";
  // Only allow same-origin relative paths; otherwise the form could be
  // tricked into bouncing the user to an external site after auth.
  const safeFrom =
    rawFrom.startsWith("/") && !rawFrom.startsWith("//") ? rawFrom : "/";
  return <GateClient from={safeFrom} />;
}
