import { Metadata } from "next";
import { WelcomeClient } from "./WelcomeClient";
import { safeInternalPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Create your profile",
  description:
    "Set up your trip profile so we can show you the best wind for your money.",
  // Auth onboarding — not a discovery page. GSC previously indexed this with
  // no declared canonical ("Duplicate without user-selected canonical" risk).
  robots: { index: false, follow: false },
  alternates: { canonical: "/welcome" },
};

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; email?: string }>;
}) {
  const { from, email } = await searchParams;
  // email param is passed from /auth/confirm when an invitee lands here so we
  // can pre-fill the field (their email is already in auth.users — no point
  // letting them type a different one).
  const safeEmail =
    typeof email === "string" && email.includes("@") ? email : undefined;
  return (
    <WelcomeClient
      from={safeInternalPath(from) ?? undefined}
      initialEmail={safeEmail}
    />
  );
}
