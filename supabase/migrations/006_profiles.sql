-- 006_profiles.sql
-- Profile sync table for v3.0 magic-link auth — mirrors `UserProfile` from src/types/index.ts.
-- Each authenticated user gets one row, keyed by auth.users.id.
-- Run via `supabase db push` or paste into Supabase Dashboard → SQL Editor → Run.
--
-- Idempotent: `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`,
-- `DROP ... IF EXISTS` before re-create. Re-running after a partial failure exits 0.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Shared trigger function — reusable by future tables in v3.0+
-- ---------------------------------------------------------------------------
-- Any table can attach this as a BEFORE UPDATE trigger to auto-bump updated_at.
-- `CREATE OR REPLACE` is the canonical version; future migrations must NOT
-- drop it during their own tear-down.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles table
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  -- Primary key is the auth.users id — one profile per authenticated user.
  -- ON DELETE CASCADE: deleting the auth user wipes the profile row too.
  user_id uuid primary key references auth.users(id) on delete cascade,

  -- Denormalised from auth.users.email for read convenience.
  -- Kept in sync by the client passing email on every upsert.
  -- We deliberately do NOT install a trigger on auth.users for this;
  -- a stale value here is recoverable (next upsert overwrites it).
  -- Maps to: UserProfile.email
  email text not null check (length(email) between 3 and 320),

  -- IATA airport code (e.g. "AMS"). Null = user hasn't set it yet.
  -- Maps to: UserProfile.homeAirport
  home_airport text,

  -- Rider discipline: "kite" | "wing" | "windsurf".
  -- Text (not enum) so adding a mode doesn't require a migration.
  -- No TypeScript top-level equivalent today — omitted on read, ignored on write
  -- until UserProfile gains a sport field (v3.0 retrospective decision item).
  sport text,

  -- "beginner" | "intermediate" | "advanced"
  -- Maps to: UserProfile.skillLevel
  skill_level text,

  -- Rider weight in kilograms. Used for quiver sizing recommendations.
  -- Maps to: UserProfile.weightKg
  weight_kg numeric,

  -- ISO 4217 currency code (e.g. "EUR") or null = auto-derive from origin airport.
  -- Maps to: UserProfile.preferences.currency
  currency text,

  -- Wind speed display unit. Kiter-native default is knots.
  -- Maps to: UserProfile.preferences.windSpeedUnit
  wind_speed_unit text not null default 'knots',

  -- NotificationPreferences object (channels, thresholds, watchSpotIds, etc.)
  -- Maps to: UserProfile.notifications
  notifications jsonb not null default '{}'::jsonb,

  -- Array of FavoriteSpot objects.
  -- Maps to: UserProfile.favoriteSpots
  favorite_spots jsonb not null default '[]'::jsonb,

  -- Array of GearItem objects.
  -- Maps to: UserProfile.gear
  gear jsonb not null default '[]'::jsonb,

  -- ISO timestamp set when the user completes the onboarding welcome form.
  -- Null = onboarding not yet finished.
  -- Maps to: UserProfile.completedAt
  completed_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Auto-bump updated_at on every write
-- ---------------------------------------------------------------------------
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

-- Authenticated users can read their own row only.
drop policy if exists profiles_owner_select on public.profiles;
create policy profiles_owner_select
  on public.profiles
  for select
  using (auth.uid() = user_id);

-- Authenticated users can insert, update, or delete their own row only.
-- WITH CHECK enforces the constraint on the incoming row (INSERT/UPDATE),
-- USING enforces it on the existing row being modified/deleted.
-- Service-role bypasses RLS by default (Supabase behaviour) — the
-- deleteProfile() helper in profiles-db.ts uses service-role for admin deletes.
-- The app itself never calls DELETE in v3.0.
drop policy if exists profiles_owner_upsert on public.profiles;
create policy profiles_owner_upsert
  on public.profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
