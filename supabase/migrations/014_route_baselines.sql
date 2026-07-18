-- 014_route_baselines.sql
-- Typical/baseline flight price per route+month, sourced from the Travelpayouts
-- (Aviasales) Data API price trends. This is the "usually $1,000" reference the
-- deal engine compares the current price against. Month-grained (YYYY-MM) and
-- slow-moving, so a long TTL is fine — the application reads/refreshes via
-- lib/route-baselines-cache.ts. Shaped with `month` so the phase-2 flex-date
-- price index can query a date range over the same rows.

create table if not exists public.route_baselines (
  origin_iata   text not null,
  dest_iata     text not null,
  month         text not null,            -- YYYY-MM
  typical_value numeric not null,         -- baseline / trend price (USD)
  cheapest_seen numeric,                  -- cheapest-found for the route+month (USD)
  currency      text not null default 'USD',
  fetched_at    timestamptz not null default now(),
  primary key (origin_iata, dest_iata, month)
);

create index if not exists route_baselines_fetched_idx
  on public.route_baselines (fetched_at);

-- RLS on. No policies for anon — only the service_role key (server-only, used
-- by lib/pricing.ts and the Travelpayouts module) can read/write. Mirrors the
-- flight_price_cache (003) / wind_forecast_cache (004) posture.
alter table public.route_baselines enable row level security;
