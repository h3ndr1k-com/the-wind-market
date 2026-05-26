-- 009_profiles_add_identity_fields.sql
-- Adds display_name, bio, home_base, phone, avatar_url to profiles.
-- These were previously "local-only" fields kept in localStorage; moving them
-- to the DB makes profiles portable across browsers and devices.
-- Idempotent: uses ADD COLUMN IF NOT EXISTS throughout.

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists bio          text,
  add column if not exists home_base    text,
  add column if not exists phone        text,
  add column if not exists avatar_url   text;
