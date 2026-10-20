-- Run after migration 019 in a disposable Supabase database. Rolls back all fixtures.
begin;
insert into auth.users(id, email, email_confirmed_at) values
 ('10000000-0000-4000-8000-000000000001', 'owner-alert-test@example.test', now()),
 ('10000000-0000-4000-8000-000000000002', 'other-alert-test@example.test', now()),
 ('10000000-0000-4000-8000-000000000003', 'unverified-alert-test@example.test', null);
insert into public.user_alerts(id, email, spot_id, origin, destination, depart_earliest, depart_latest, price_threshold_usd, active, legacy_claim_pending) values
 ('20000000-0000-4000-8000-000000000001','owner-alert-test@example.test','tarifa','YUL','AGP',current_date+1,current_date+8,500,false,true),
 ('20000000-0000-4000-8000-000000000002','other-alert-test@example.test','tarifa','YUL','AGP',current_date+1,current_date+8,500,false,true),
 ('20000000-0000-4000-8000-000000000003','unverified-alert-test@example.test','tarifa','YUL','AGP',current_date+1,current_date+8,500,false,true),
 ('20000000-0000-4000-8000-000000000004','owner-alert-test@example.test','tarifa','YUL','AGP',current_date+1,current_date+8,500,false,false);
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select public.claim_legacy_alerts();
select public.claim_legacy_alerts(); -- idempotent
reset role;
do $$ begin
 if not exists(select 1 from public.user_alerts where id='20000000-0000-4000-8000-000000000001' and user_id='10000000-0000-4000-8000-000000000001' and active) then raise exception 'owner claim failed'; end if;
 if exists(select 1 from public.user_alerts where id='20000000-0000-4000-8000-000000000002' and (user_id is not null or active)) then raise exception 'cross-account claim'; end if;
 if exists(select 1 from public.user_alerts where id='20000000-0000-4000-8000-000000000004' and active) then raise exception 'deleted alert resurrected'; end if;
 if exists(select 1 from public.user_alerts_due where user_id is null) then raise exception 'cron sees unowned alerts'; end if;
 if has_function_privilege('anon','public.claim_legacy_alerts()','execute') then raise exception 'anonymous claim permission'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
do $$ begin
 begin
  perform public.claim_legacy_alerts();
  raise exception 'unverified claim succeeded';
 exception when others then
  if sqlerrm <> 'verified account required' then raise; end if;
 end;
end $$;
reset role;
rollback;
