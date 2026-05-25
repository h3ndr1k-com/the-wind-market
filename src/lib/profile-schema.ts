// Pure data types + snake↔camel mapping between the `profiles` DB row and
// UserProfile. No server imports — safe to use in both server helpers and
// the browser useProfile hook.
//
// Keep in sync with:
//   supabase/migrations/006_profiles.sql
//   src/types/index.ts  (UserProfile)

import { UserProfile } from "@/types";

export interface ProfileRow {
  user_id: string;
  email: string;
  home_airport: string | null;
  sport: string | null;
  skill_level: string | null;
  weight_kg: number | null;
  currency: string | null;
  wind_speed_unit: string;
  notifications: Record<string, unknown>;
  favorite_spots: unknown[];
  gear: unknown[];
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

// DB fields that live in Supabase. Local-only fields (name, avatarUrl, bio,
// homeBase, phone) are not in the DB — callers merge them from localStorage.
const DB_DEFAULTS: Pick<
  UserProfile,
  "email" | "homeAirport" | "skillLevel" | "weightKg" | "preferences" | "notifications" | "favoriteSpots" | "gear" | "completedAt"
> = {
  email: "",
  homeAirport: "",
  skillLevel: "intermediate",
  weightKg: null,
  preferences: { currency: null, windSpeedUnit: "knots" },
  notifications: {
    channels: ["email"],
    watchSpotIds: [],
    watchAirport: "",
    windThresholdKts: 18,
    windThresholdPct: 60,
    maxFlightPriceUsd: null,
    alertWind: false,
    alertFlight: false,
    alertWindValue: false,
    minWindValueStars: 4.0,
  },
  favoriteSpots: [],
  gear: [],
  completedAt: null,
};

export function rowToProfile(row: ProfileRow): Pick<UserProfile,
  "email" | "homeAirport" | "skillLevel" | "weightKg" | "preferences" | "notifications" | "favoriteSpots" | "gear" | "completedAt"
> {
  return {
    email: row.email,
    homeAirport: row.home_airport ?? "",
    skillLevel: (row.skill_level as UserProfile["skillLevel"]) ?? DB_DEFAULTS.skillLevel,
    weightKg: row.weight_kg,
    preferences: {
      currency: row.currency,
      windSpeedUnit:
        (row.wind_speed_unit as UserProfile["preferences"]["windSpeedUnit"]) ??
        DB_DEFAULTS.preferences.windSpeedUnit,
    },
    notifications: {
      ...DB_DEFAULTS.notifications,
      ...(row.notifications as Partial<UserProfile["notifications"]>),
    },
    favoriteSpots: (row.favorite_spots as UserProfile["favoriteSpots"]) ?? [],
    gear: (row.gear as UserProfile["gear"]) ?? [],
    completedAt: row.completed_at,
  };
}

export function profileToRow(
  userId: string,
  patch: Partial<UserProfile>
): Partial<ProfileRow> & { user_id: string } {
  const row: Partial<ProfileRow> & { user_id: string } = { user_id: userId };

  if (patch.email !== undefined) row.email = patch.email;
  if (patch.homeAirport !== undefined) row.home_airport = patch.homeAirport || null;
  if (patch.skillLevel !== undefined) row.skill_level = patch.skillLevel;
  if (patch.weightKg !== undefined) row.weight_kg = patch.weightKg;
  if (patch.preferences !== undefined) {
    if (patch.preferences.currency !== undefined) row.currency = patch.preferences.currency;
    if (patch.preferences.windSpeedUnit !== undefined)
      row.wind_speed_unit = patch.preferences.windSpeedUnit;
  }
  if (patch.notifications !== undefined)
    row.notifications = patch.notifications as unknown as Record<string, unknown>;
  if (patch.favoriteSpots !== undefined) row.favorite_spots = patch.favoriteSpots;
  if (patch.gear !== undefined) row.gear = patch.gear;
  if (patch.completedAt !== undefined) row.completed_at = patch.completedAt;

  return row;
}
