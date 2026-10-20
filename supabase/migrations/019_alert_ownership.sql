begin;
alter table public.user_alerts
  add column user_id uuid references auth.users(id) on delete cascade,
  add column legacy_claim_pending boolean not null default false;
create index user_alerts_user_id_idx on public.user_alerts(user_id);
-- Preserve which legacy subscriptions were active, but stop sending until claimed.
update public.user_alerts set legacy_claim_pending = active, active = false
where user_id is null;
alter table public.user_alerts enable row level security;

-- No caller-supplied identity. Only a server-validated, confirmed account may claim.
create or replace function public.claim_legacy_alerts()
returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid(); owner_email text;
begin
  select lower(trim(email)) into owner_email from auth.users
  where id = owner_id and email_confirmed_at is not null;
  if owner_email is null then raise exception 'verified account required'; end if;
  update public.user_alerts
  set user_id = owner_id,
      active = legacy_claim_pending and depart_latest >= current_date,
      legacy_claim_pending = false
  where user_id is null and lower(trim(email)) = owner_email;
end;
$$;
revoke all on function public.claim_legacy_alerts() from public, anon;
grant execute on function public.claim_legacy_alerts() to authenticated;
-- Drop/recreate to avoid changing the column order of the original SELECT * view.
drop view public.user_alerts_due;
create view public.user_alerts_due with (security_invoker = true) as
select * from public.user_alerts
where active = true and user_id is not null and depart_latest >= current_date
and (snoozed_until is null or snoozed_until <= now());
revoke all on public.user_alerts_due from public, anon, authenticated;
grant select on public.user_alerts_due to service_role;
commit;
