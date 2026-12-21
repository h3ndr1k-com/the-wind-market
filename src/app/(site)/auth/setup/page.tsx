import type { Metadata } from "next";
import { SetupClient } from "./SetupClient";

export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  const safeEmail =
    typeof email === "string" && email.includes("@") ? email : undefined;
  return <SetupClient email={safeEmail} />;
}
