import { LoginClient } from "./LoginClient";
import { safeInternalPath } from "@/lib/safe-redirect";

export const metadata = {
  title: "Sign in",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; from?: string; next?: string }>;
}) {
  const { error, from, next } = await searchParams;
  const redirectTarget = safeInternalPath(from) ?? safeInternalPath(next);
  return <LoginClient error={error} from={redirectTarget ?? undefined} />;
}
