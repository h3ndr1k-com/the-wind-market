-- 006_beta_signups_auth_trigger.sql
-- Auto-populate beta_signups when a user is invited via the Supabase dashboard
-- (auth.admin.inviteUserByEmail). Self-signups (invited_at = NULL) are ignored
-- so this doesn't leak users into the beta list if signup is ever opened up.
--
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query →
-- paste → run). Idempotent — safe to re-run.

-- 1. Link beta_signups → auth.users.
--    Nullable so existing rows (filled via /api/beta-signup form) stay valid;
--    they'll get user_id = NULL until backfilled or the user is re-invited.
--    ON DELETE CASCADE: deleting an auth.users row also drops its beta_signups
--    row (GDPR right-to-erasure friendly).
alter table public.beta_signups
  add column if not exists user_id uuid
  references auth.users(id) on delete cascade;

-- Defensive: at most one beta_signups row per auth user. Partial index so
-- legacy rows with user_id = NULL don't collide with each other.
create unique index if not exists beta_signups_user_id_unique
  on public.beta_signups (user_id)
  where user_id is not null;

-- 2. Trigger function. SECURITY DEFINER lets it bypass RLS on beta_signups.
--    Pinned search_path prevents privilege-escalation via shadowed names.
create or replace function public.handle_new_invited_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Only fire for dashboard-issued invites. invited_at is set by
  -- auth.admin.inviteUserByEmail and the Dashboard "Invite user" button.
  if new.invited_at is null then
    return new;
  end if;

  -- Guard against NULL/blank emails (defensive — Supabase shouldn't issue an
  -- invite without one, but a malformed provider row shouldn't break auth).
  if new.email is null or length(trim(new.email)) = 0 then
    return new;
  end if;

  -- Insert only the identity columns. Onboarding fields (sport, skill_level,
  -- frequency, home_airport, kite_sizes) are NULL until the user fills the
  -- profile form, which merges via /api/beta-signup.
  --
  -- If the email already exists (e.g. they filled the form before being
  -- invited), leave that row alone — user_id stays NULL on the legacy row
  -- and you can backfill manually if you care.
  insert into public.beta_signups (user_id, email)
  values (new.id, lower(new.email))
  on conflict (lower(email)) do nothing;

  return new;
exception
  -- Never break the auth.users INSERT because of a downstream failure.
  -- Surfaces in Supabase logs as a warning.
  when others then
    raise warning 'handle_new_invited_user: failed for user % (email %): %', new.id, new.email, sqlerrm;
    return new;
end;
$$;

-- 3. Wire the trigger onto auth.users. drop+create so re-running this
--    migration replaces the trigger cleanly instead of erroring.
drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited
  after insert on auth.users
  for each row
  execute function public.handle_new_invited_user();
