-- 012_community_reviews.sql
-- Community Phase A: spot reviews + helpful votes + a public profile view.
-- Reviews are public-readable when not reported; votes are owner-private and
-- enforce one-vote-per-user-per-review. Helpful count bumps happen server-side
-- via the service role from the vote endpoint.
--
-- Depends on:
--   - 006_profiles.sql (profiles table, set_updated_at)
--   - 009_profiles_add_identity_fields.sql (display_name, avatar_url, home_base, bio)
-- Idempotent.

create table if not exists public.spot_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  spot_id text not null,

  rating int not null check (rating between 1 and 5),
  visit_date date not null,
  title text not null check (length(title) between 5 and 100),
  body  text not null check (length(body)  between 20 and 2000),

  avg_wind_kts numeric check (avg_wind_kts is null or (avg_wind_kts >= 0 and avg_wind_kts <= 60)),
  wind_direction text check (
    wind_direction is null
    or wind_direction in ('N','NE','E','SE','S','SW','W','NW')
  ),
  gusty boolean,
  water_condition text check (
    water_condition is null
    or water_condition in ('flat','wave','chop')
  ),

  helpful_count int not null default 0,
  reported boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists spot_reviews_spot_recent_idx
  on public.spot_reviews (spot_id, created_at desc)
  where reported = false;

create index if not exists spot_reviews_user_idx
  on public.spot_reviews (user_id, created_at desc);

create index if not exists spot_reviews_recent_idx
  on public.spot_reviews (created_at desc)
  where reported = false;

drop trigger if exists spot_reviews_set_updated_at on public.spot_reviews;
create trigger spot_reviews_set_updated_at
  before update on public.spot_reviews
  for each row
  execute function public.set_updated_at();

alter table public.spot_reviews enable row level security;

drop policy if exists spot_reviews_public_read on public.spot_reviews;
create policy spot_reviews_public_read
  on public.spot_reviews
  for select
  using (reported = false or auth.uid() = user_id);

drop policy if exists spot_reviews_owner_write on public.spot_reviews;
create policy spot_reviews_owner_write
  on public.spot_reviews
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- review_votes — one helpful vote per (user, review)
-- ---------------------------------------------------------------------------
create table if not exists public.review_votes (
  review_id uuid not null references public.spot_reviews(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);

create index if not exists review_votes_user_idx
  on public.review_votes (user_id);

alter table public.review_votes enable row level security;

drop policy if exists review_votes_owner_select on public.review_votes;
create policy review_votes_owner_select
  on public.review_votes
  for select
  using (auth.uid() = user_id);

drop policy if exists review_votes_owner_write on public.review_votes;
create policy review_votes_owner_write
  on public.review_votes
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- public_profiles view — anon-readable slice of profiles for joins from
-- community tables. Only exposes columns safe to show to other riders.
-- Filtered to onboarded users with a display_name so half-set-up rows
-- stay hidden.
-- ---------------------------------------------------------------------------
drop view if exists public.public_profiles;
create view public.public_profiles as
  select
    user_id,
    display_name,
    avatar_url,
    skill_level,
    home_base,
    bio,
    completed_at
  from public.profiles
  where display_name is not null
    and completed_at is not null;

grant select on public.public_profiles to anon, authenticated;
