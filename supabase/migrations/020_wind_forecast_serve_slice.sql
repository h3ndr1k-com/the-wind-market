-- 020_wind_forecast_serve_slice.sql
-- Disk IO budget fix (2026-11). The trending rebuild after every warm run
-- read every spot's full 336-hour forecast payload and then discarded the
-- second week in application code. This function returns only the first
-- p_hours elements of each payload, so Postgres serializes and ships about
-- half as much per row.
--
-- Called by src/lib/wind-cache.ts (queryServeChunk) via PostgREST RPC with
-- the service_role key. The app falls back to a plain table read when this
-- function is missing, so code and migration can deploy in either order.

create or replace function public.wind_forecast_serve_slice(
  p_spot_ids text[],
  p_hours integer
)
returns table (
  spot_id text,
  payload jsonb,
  fetched_at timestamptz,
  expires_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    c.spot_id,
    case
      when jsonb_typeof(c.payload) = 'array'
        and jsonb_array_length(c.payload) > p_hours
      then jsonb_path_query_array(
        c.payload,
        ('$[0 to ' || (greatest(p_hours, 1) - 1)::text || ']')::jsonpath
      )
      else c.payload
    end as payload,
    c.fetched_at,
    c.expires_at
  from public.wind_forecast_cache c
  where c.spot_id = any (p_spot_ids);
$$;

-- Server-only, like the table itself (RLS on, no anon/authenticated policies).
revoke all on function public.wind_forecast_serve_slice(text[], integer) from public;
revoke all on function public.wind_forecast_serve_slice(text[], integer) from anon, authenticated;
grant execute on function public.wind_forecast_serve_slice(text[], integer) to service_role;
