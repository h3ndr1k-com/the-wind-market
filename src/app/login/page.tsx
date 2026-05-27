import { LoginClient } from "./LoginClient";
import { safeInternalPath } from "@/lib/safe-redirect";

export const metadata = {
  title: "Sign in",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; from?: string }>;
}) {
  const { error, from } = await searchParams;
  return <LoginClient error={error} from={safeInternalPath(from) ?? undefined} />;
}
