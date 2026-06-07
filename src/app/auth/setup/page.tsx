import { SetupClient } from "./SetupClient";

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
