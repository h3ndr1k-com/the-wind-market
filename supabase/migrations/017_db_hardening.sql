-- 017_db_hardening.sql
-- Safe, non-breaking hardening pass (priorities 1–4):
--   1. Revoke PostgREST EXECUTE on trigger-only SECURITY DEFINER functions
--   2. One review per (user_id, spot_id)
--   3. Capture prod drift (user_alerts RLS, beta_signups.user_id) + soft cache prune
--   4. RLS initplan polish + split FOR ALL owner-write policies
--
-- Does NOT change: service-role-only cache posture, messaging column grants,
-- public_profiles SECURITY DEFINER (anon community reads depend on it).
-- Idempotent where practical.

-- ---------------------------------------------------------------------------
-- Priority 1 — SECURITY: trigger-only functions must not be callable via /rpc
-- ---------------------------------------------------------------------------
-- Pattern matches 015_messaging.sql for bump_conversation_on_message().

revoke execute on function public.handle_invited_user() from public, anon, authenticated;
revoke execute on function public.sync_review_helpful_count() from public, anon, authenticated;

-- Orphan duplicate of handle_invited_user (no trigger attached in prod).
drop function if exists public.handle_new_invited_user();

-- ---------------------------------------------------------------------------
-- Priority 2 — Data integrity: one review per user per spot
-- ---------------------------------------------------------------------------
-- Apply only after confirming no duplicate (user_id, spot_id) pairs.
-- (Verified empty at hardening time; IF NOT EXISTS keeps re-runs safe.)

create unique index if not exists spot_reviews_one_per_user_spot
  on public.spot_reviews (user_id, spot_id);

-- ---------------------------------------------------------------------------
-- Priority 3 — Hygiene / prod drift capture
-- ---------------------------------------------------------------------------

-- 3a. user_alerts: prod already has RLS ENABLED with no policies (service-role
-- only). Migration 001 said DISABLE; reconcile repo to prod intent.
-- Do NOT add anon/authenticated policies.
alter table public.user_alerts enable row level security;

-- 3b. beta_signups.user_id + unique partial index (exist in prod, missing
-- from numbered migrations 001–016).
alter table public.beta_signups
  add column if not exists user_id uuid;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'beta_signups_user_id_fkey'
       and conrelid = 'public.beta_signups'::regclass
  ) then
    alter table public.beta_signups
      add constraint beta_signups_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end $$;

create unique index if not exists beta_signups_user_id_unique
  on public.beta_signups (user_id)
  where user_id is not null;

-- 3c. Soft cache prune helper — expired/old rows only. Not scheduled here;
-- call via service_role (Dashboard SQL, cron edge function, or script).
-- Soft retention:
--   flight_price_cache: expires_at older than 7 days
--   flight_prices:      fetched_at older than 7 days
--   flight_price_history: fetched_at older than 90 days
create or replace function public.prune_expired_flight_caches()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_cache   int;
  deleted_prices  int;
  deleted_history int;
begin
  delete from public.flight_price_cache
   where expires_at < now() - interval '7 days';
  get diagnostics deleted_cache = row_count;

  delete from public.flight_prices
   where fetched_at < now() - interval '7 days';
  get diagnostics deleted_prices = row_count;

  delete from public.flight_price_history
   where fetched_at < now() - interval '90 days';
  get diagnostics deleted_history = row_count;

  return jsonb_build_object(
    'flight_price_cache', deleted_cache,
    'flight_prices', deleted_prices,
    'flight_price_history', deleted_history,
    'pruned_at', now()
  );
end;
$$;

-- Trigger/RPC posture: not for anon/authenticated. service_role retains EXECUTE.
revoke execute on function public.prune_expired_flight_caches() from public, anon, authenticated;

-- public_profiles: intentionally left SECURITY DEFINER.
-- Anon community joins read this view; profiles RLS is owner-only, so
-- security_invoker would hide public display_name/avatar slices from anon
-- unless a separate public-read policy is added. Deferred on purpose.

-- ---------------------------------------------------------------------------
-- Priority 4 — Scale prep: (select auth.uid()) + split FOR ALL owner writes
-- ---------------------------------------------------------------------------
-- Same USING/WITH CHECK semantics; better initplan; removes multiple permissive
-- SELECT policies caused by FOR ALL overlapping dedicated SELECT policies.

-- ---- profiles ----
drop policy if exists profiles_owner_select on public.profiles;
create policy profiles_owner_select
  on public.profiles
  for select
  using ((select auth.uid()) = user_id);

drop policy if exists profiles_owner_upsert on public.profiles;
drop policy if exists profiles_owner_insert on public.profiles;
drop policy if exists profiles_owner_update on public.profiles;
drop policy if exists profiles_owner_delete on public.profiles;

create policy profiles_owner_insert
  on public.profiles
  for insert
  with check ((select auth.uid()) = user_id);

create policy profiles_owner_update
  on public.profiles
  for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy profiles_owner_delete
  on public.profiles
  for delete
  using ((select auth.uid()) = user_id);

-- ---- user_trips ----
drop policy if exists user_trips_public_read on public.user_trips;
create policy user_trips_public_read
  on public.user_trips
  for select
  using (visibility = 'public' or (select auth.uid()) = user_id);

drop policy if exists user_trips_owner_write on public.user_trips;
drop policy if exists user_trips_owner_insert on public.user_trips;
drop policy if exists user_trips_owner_update on public.user_trips;
drop policy if exists user_trips_owner_delete on public.user_trips;

create policy user_trips_owner_insert
  on public.user_trips
  for insert
  with check ((select auth.uid()) = user_id);

create policy user_trips_owner_update
  on public.user_trips
  for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy user_trips_owner_delete
  on public.user_trips
  for delete
  using ((select auth.uid()) = user_id);

-- ---- spot_reviews ----
drop policy if exists spot_reviews_public_read on public.spot_reviews;
create policy spot_reviews_public_read
  on public.spot_reviews
  for select
  using (reported = false or (select auth.uid()) = user_id);

drop policy if exists spot_reviews_owner_write on public.spot_reviews;
drop policy if exists spot_reviews_owner_insert on public.spot_reviews;
drop policy if exists spot_reviews_owner_update on public.spot_reviews;
drop policy if exists spot_reviews_owner_delete on public.spot_reviews;

create policy spot_reviews_owner_insert
  on public.spot_reviews
  for insert
  with check ((select auth.uid()) = user_id);

create policy spot_reviews_owner_update
  on public.spot_reviews
  for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy spot_reviews_owner_delete
  on public.spot_reviews
  for delete
  using ((select auth.uid()) = user_id);

-- ---- review_votes ----
drop policy if exists review_votes_owner_select on public.review_votes;
create policy review_votes_owner_select
  on public.review_votes
  for select
  using ((select auth.uid()) = user_id);

drop policy if exists review_votes_owner_write on public.review_votes;
drop policy if exists review_votes_owner_insert on public.review_votes;
drop policy if exists review_votes_owner_update on public.review_votes;
drop policy if exists review_votes_owner_delete on public.review_votes;

create policy review_votes_owner_insert
  on public.review_votes
  for insert
  with check ((select auth.uid()) = user_id);

create policy review_votes_owner_update
  on public.review_votes
  for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy review_votes_owner_delete
  on public.review_votes
  for delete
  using ((select auth.uid()) = user_id);

-- ---- conversations (command split already correct; initplan only) ----
drop policy if exists conversations_participant_read on public.conversations;
create policy conversations_participant_read
  on public.conversations
  for select
  using ((select auth.uid()) = user_a or (select auth.uid()) = user_b);

drop policy if exists conversations_participant_insert on public.conversations;
create policy conversations_participant_insert
  on public.conversations
  for insert
  with check (
    ((select auth.uid()) = user_a or (select auth.uid()) = user_b)
    and initiated_by = (select auth.uid())
  );

drop policy if exists conversations_recipient_respond on public.conversations;
create policy conversations_recipient_respond
  on public.conversations
  for update
  using (
    ((select auth.uid()) = user_a or (select auth.uid()) = user_b)
    and (select auth.uid()) <> initiated_by
    and status = 'pending'
  )
  with check (
    ((select auth.uid()) = user_a or (select auth.uid()) = user_b)
    and (select auth.uid()) <> initiated_by
  );

-- ---- messages (column grants unchanged; initplan only) ----
drop policy if exists messages_participant_read on public.messages;
create policy messages_participant_read
  on public.messages
  for select
  using (
    exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = (select auth.uid()) or c.user_b = (select auth.uid()))
    )
  );

drop policy if exists messages_sender_insert on public.messages;
create policy messages_sender_insert
  on public.messages
  for insert
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = (select auth.uid()) or c.user_b = (select auth.uid()))
         and (
           c.status = 'accepted'
           or (c.status = 'pending' and c.initiated_by = (select auth.uid()))
         )
    )
  );

drop policy if exists messages_recipient_update on public.messages;
create policy messages_recipient_update
  on public.messages
  for update
  using (
    sender_id <> (select auth.uid())
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = (select auth.uid()) or c.user_b = (select auth.uid()))
    )
  )
  with check (
    sender_id <> (select auth.uid())
    and exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and (c.user_a = (select auth.uid()) or c.user_b = (select auth.uid()))
    )
  );
