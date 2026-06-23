-- 011_community_trips.sql
-- Community Phase A: user-planned trips. Each row is one user announcing
-- a future visit to a spot, with a date window and a visibility setting.
-- Anonymous visitors can read public, upcoming trips; authenticated users
-- can read/write their own rows regardless of visibility (RLS-enforced).
--
-- Depends on:
--   - 006_profiles.sql (public.set_updated_at function)
--   - 009_profiles_add_identity_fields.sql (display_name on profiles, used
--     by the public_profiles view in migration 012)
-- Idempotent: CREATE TABLE IF NOT EXISTS, DROP POLICY IF EXISTS.

create table if not exists public.user_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,

  -- spot_id is the curated KITE_SPOTS slug (e.g. "valdevaqueros-tarifa").
  -- Text rather than FK because spots live in code, not a DB table.
  spot_id text not null,

  -- Optional destination cluster slug (e.g. "tarifa") for future
  -- destination-level aggregation; nullable so existing flows don't break.
  destination_id text,

  date_start date not null,
  date_end   date not null,

  -- "public" → visible to anon visitors on the spot detail "Riders here soon"
  -- strip; "followers" → reserved for Phase B (treat as private until then);
  -- "private" → only the owner can see it.
  visibility text not null default 'public'
    check (visibility in ('public', 'followers', 'private')),

  note text check (note is null or length(note) <= 280),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint user_trips_date_order check (date_end >= date_start)
);

create index if not exists user_trips_spot_window_idx
  on public.user_trips (spot_id, date_start)
  where visibility = 'public';

create index if not exists user_trips_user_idx
  on public.user_trips (user_id, date_start desc);

create index if not exists user_trips_recent_public_idx
  on public.user_trips (created_at desc)
  where visibility = 'public';

drop trigger if exists user_trips_set_updated_at on public.user_trips;
create trigger user_trips_set_updated_at
  before update on public.user_trips
  for each row
  execute function public.set_updated_at();

alter table public.user_trips enable row level security;

drop policy if exists user_trips_public_read on public.user_trips;
create policy user_trips_public_read
  on public.user_trips
  for select
  using (visibility = 'public' or auth.uid() = user_id);

drop policy if exists user_trips_owner_write on public.user_trips;
create policy user_trips_owner_write
  on public.user_trips
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
