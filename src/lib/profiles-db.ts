// SERVER ONLY — do not import from a client component.
// Importing createServiceClient pulls SUPABASE_SERVICE_ROLE_KEY, which is
// undefined client-side and will cause a hard error if mis-imported.

import { UserProfile } from "@/types";
import { DEFAULT_PROFILE } from "@/hooks/useProfile";
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { ProfileRow, rowToProfile, profileToRow } from "@/lib/profile-schema";

export type { ProfileRow };
export { rowToProfile, profileToRow };

export async function getProfile(userId: string): Promise<UserProfile | null> {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .limit(1)
    .single();

  if (error) {
    if (error.code === "PGRST116") return null;
    throw new Error(`getProfile failed: ${error.message}`);
  }

  const dbFields = rowToProfile(data as ProfileRow);
  return { ...DEFAULT_PROFILE, ...dbFields };
}

export async function upsertProfile(
  userId: string,
  patch: Partial<UserProfile>
): Promise<UserProfile> {
  const supabase = createServerClient();
  const row = profileToRow(userId, patch);

  const { data, error } = await supabase
    .from("profiles")
    .upsert(row, { onConflict: "user_id" })
    .select()
    .single();

  if (error) throw new Error(`upsertProfile failed: ${error.message}`);
  const dbFields = rowToProfile(data as ProfileRow);
  return { ...DEFAULT_PROFILE, ...dbFields };
}

// v4: account deletion flow — not invoked in v3.0.
export async function deleteProfile(userId: string): Promise<void> {
  const supabase = createServiceClient();
  const { error } = await supabase.from("profiles").delete().eq("user_id", userId);
  if (error) throw new Error(`deleteProfile failed: ${error.message}`);
}
