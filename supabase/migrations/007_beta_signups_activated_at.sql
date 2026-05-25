-- 007_beta_signups_activated_at.sql
-- Adds `activated_at` to beta_signups so we can track which invited users
-- have completed magic-link sign-in at least once. Set by /auth/callback
-- on first login if the email is on the list.
-- Run via `supabase db push` or paste into Supabase Dashboard → SQL Editor.

alter table public.beta_signups
  add column if not exists activated_at timestamptz;
