-- 004_wind_forecast_cache.sql
-- L2 persistent cache for Open-Meteo wind forecasts. Mirrors the
-- flight_price_cache pattern (003). Survives Vercel cold starts so the
-- server-side ranker on /api/destinations responds fast even when the
-- in-memory CACHE in wind-api.ts is empty.
--
-- TTL is 30 min (enforced by application via expires_at). The warm-wind
-- cron walks every spot every 30 min so the cache is generally hot during
-- US/EU daytime traffic.

create table if not exists public.wind_forecast_cache (
  spot_id text primary key,
  payload jsonb not null,           -- HourlyWind[] for this spot
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists wind_forecast_cache_expires_idx
  on public.wind_forecast_cache (expires_at);

-- RLS on. No policies for anon — only the service_role key (server-only,
-- used by /api/destinations and the warm-wind cron) reads/writes.
alter table public.wind_forecast_cache enable row level security;
