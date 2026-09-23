-- 018_rate_limit_buckets.sql
-- Shared sliding-window limiter for paid/public API budgets (search, wind).
-- Service-role only — PostgREST anon/authenticated must not call the RPC.
-- Idempotent. Apply to production separately after review; do not run from CI.

create table if not exists public.rate_limit_buckets (
  bucket_key text primary key,
  window_start timestamptz not null,
  hit_count integer not null default 0
);

alter table public.rate_limit_buckets enable row level security;

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  now_ts timestamptz := now();
  rec public.rate_limit_buckets%rowtype;
  window_interval interval;
  retry_after integer;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 256 then
    raise exception 'invalid rate limit key';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000 then
    raise exception 'invalid rate limit';
  end if;
  if p_window_ms is null or p_window_ms < 1000 or p_window_ms > 86400000 then
    raise exception 'invalid rate limit window';
  end if;

  window_interval := make_interval(secs => p_window_ms / 1000.0);

  insert into public.rate_limit_buckets as t (bucket_key, window_start, hit_count)
  values (p_key, now_ts, 1)
  on conflict (bucket_key) do update
    set
      window_start = case
        when t.window_start + window_interval <= now_ts then now_ts
        else t.window_start
      end,
      hit_count = case
        when t.window_start + window_interval <= now_ts then 1
        else t.hit_count + 1
      end
  returning * into rec;

  retry_after := greatest(
    1,
    ceil(extract(epoch from (rec.window_start + window_interval - now_ts)))::int
  );

  return jsonb_build_object(
    'allowed', rec.hit_count <= p_limit,
    'count', rec.hit_count,
    'retryAfterSec', retry_after
  );
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
