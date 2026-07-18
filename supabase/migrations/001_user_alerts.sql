-- 001_user_alerts.sql
-- Deal alerts: user asks to be pinged when a spot's price drops OR wind stars rise.
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → paste → run).

create extension if not exists "pgcrypto";

create table if not exists public.user_alerts (
  id uuid primary key default gen_random_uuid(),

  -- Identity. For MVP this is the user's email (no password auth yet).
  -- When Supabase auth lands (v4), we'll add a user_id column that references
  -- auth.users and migrate existing rows by email.
  email text not null check (length(email) between 3 and 320),

  -- What spot are we watching?
  spot_id text not null,           -- KiteSpot.id from src/lib/spots-data.ts
  origin text not null,            -- IATA (e.g. "YUL")
  destination text not null,       -- IATA of nearestAirport
  -- Legacy column names retained for compatibility. The application contract
  -- treats these as the exact outbound and return dates for one watched trip.
  depart_earliest date not null,
  depart_latest date not null,

  -- Triggers. At least one must be set. The check constraint enforces this.
  price_threshold_usd numeric(10, 2),      -- fire when live price <= this
  min_wind_value_stars numeric(3, 1),      -- fire when Wind Value >= this (0.0–5.0)

  -- Snooze: after firing, wait this long before re-evaluating. Stops daily
  -- repeat emails when a price stays cheap for a week.
  snoozed_until timestamptz,

  active boolean not null default true,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now(),

  constraint at_least_one_trigger check (
    price_threshold_usd is not null or min_wind_value_stars is not null
  ),
  constraint date_range_ordered check (
    depart_latest >= depart_earliest
  )
);

-- Index for the cron job's main query: "give me all active non-snoozed alerts".
-- The where-clause makes this a partial index, tiny on disk until we have scale.
create index if not exists idx_user_alerts_cron
  on public.user_alerts (active, snoozed_until)
  where active = true;

-- Index for the user's own view of their alerts (/alerts page).
create index if not exists idx_user_alerts_email
  on public.user_alerts (email)
  where active = true;

-- RLS note: we are NOT enabling row-level security for MVP. The API layer
-- enforces email-match on all reads/writes via a server-side Supabase client
-- that uses the service-role key. When real auth lands, we'll flip RLS on and
-- migrate the policy to match auth.uid() against a future user_id column.
-- Until then, keep the service_role key server-only and never expose the
-- anon key for writes to this table.
alter table public.user_alerts disable row level security;

-- Convenience view for the cron: alerts that are due for evaluation.
-- "Due" = active AND (never snoozed OR snooze has expired).
create or replace view public.user_alerts_due as
  select *
  from public.user_alerts
  where active = true
    and (snoozed_until is null or snoozed_until <= now());
