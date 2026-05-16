-- 002_beta_signups.sql
-- Beta signup capture: collects email + onboarding answers for closed beta.
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query → paste → run).

create extension if not exists "pgcrypto";

create table if not exists public.beta_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  sport text,                          -- "kite" | "wing" | "windsurf" | null
  skill_level text,                    -- "beginner" | "intermediate" | "advanced" | null
  frequency text,                      -- "weekly" | "monthly" | "rarely" | "starting" | null
  home_airport text,                   -- IATA code, 3 chars
  kite_sizes int[],                    -- e.g. [7, 9, 12]
  created_at timestamptz not null default now()
);

-- Case-insensitive uniqueness on email so "Hdky@PM.me" and "hdky@pm.me" collide.
create unique index if not exists beta_signups_email_unique
  on public.beta_signups (lower(email));

-- RLS on, no policies: only the service_role key (used by /api/beta-signup)
-- can read or write. Anon key from the browser cannot touch this table.
alter table public.beta_signups enable row level security;
