// SERVER ONLY — uses next/headers, do not import from client components.
import { createSessionClient } from "./server";

export async function getUserFromCookies() {
  const supabase = await createSessionClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

export async function requireUser() {
  const user = await getUserFromCookies();
  if (!user) throw new Error("Unauthenticated");
  return user;
}
