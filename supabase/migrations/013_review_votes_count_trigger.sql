-- ---------------------------------------------------------------------------
-- 013: helpful_count integrity
--
-- Problem: the vote API maintained spot_reviews.helpful_count with a
-- read-compute-write against the service role — concurrent votes lost
-- increments, and a failed write after a successful review_votes insert left
-- the count permanently under-counted (the unique constraint blocks retries).
--
-- Fix: a trigger on review_votes recomputes the count from the vote rows on
-- every insert/delete. COUNT(*)-based rather than +/-1 so it is atomic under
-- concurrency and self-heals any historical drift. SECURITY DEFINER because
-- the voter is not the review owner, so their role may not UPDATE the row.
-- ---------------------------------------------------------------------------

create or replace function public.sync_review_helpful_count()
returns trigger
security definer
set search_path = public
language plpgsql
as $$
declare
  target uuid := coalesce(new.review_id, old.review_id);
begin
  update public.spot_reviews
     set helpful_count = (
       select count(*) from public.review_votes where review_id = target
     )
   where id = target;
  return null;
end;
$$;

drop trigger if exists review_votes_sync_count on public.review_votes;
create trigger review_votes_sync_count
after insert or delete on public.review_votes
for each row execute function public.sync_review_helpful_count();

-- ---------------------------------------------------------------------------
-- Column hardening: the owner-write RLS policy (012) covers ALL columns, so a
-- review owner could inflate their own helpful_count (or clear `reported`)
-- with a direct PostgREST update using the anon key. Restrict UPDATE to the
-- columns an owner may legitimately edit. helpful_count is trigger-owned;
-- reported is moderation-owned (service role only).
-- ---------------------------------------------------------------------------

revoke update on public.spot_reviews from authenticated, anon;
grant update (rating, visit_date, title, body, avg_wind_kts, wind_direction, gusty, water_condition)
  on public.spot_reviews to authenticated;

-- Backfill any counts that drifted under the old read-compute-write path.
update public.spot_reviews r
   set helpful_count = coalesce(
     (select count(*) from public.review_votes v where v.review_id = r.id), 0)
 where r.helpful_count is distinct from coalesce(
     (select count(*) from public.review_votes v where v.review_id = r.id), 0);
