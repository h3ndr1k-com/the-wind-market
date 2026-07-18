-- 015_flight_prices.sql
-- Short-TTL cache of CURRENT fixed-date quotes for the deal engine, keyed by the
-- exact itinerary. Distinct from flight_price_cache (003): that stores the full
-- FlightPrice payload for the legacy /deals client path; this stores the lean
-- current-value + deal-link the new narrow-then-price search engine needs, with
-- an explicit `source` so we know whether the quote came from Travelpayouts
-- (cached, free) or a Duffel live cache-miss fallback. TTL enforced by the app
-- via fetched_at (lib/flight-prices-cache.ts).

create table if not exists public.flight_prices (
  id              bigint generated always as identity primary key,
  origin_iata     text not null,
  dest_iata       text not null,
  depart_date     date not null,
  return_date     date,                    -- null = one-way (V1 search is round-trip)
  current_value   numeric not null,        -- current quote (USD)
  currency        text not null default 'USD',
  source          text not null,           -- 'travelpayouts' | 'duffel'
  num_connections int,                     -- stops on the cheapest itinerary, when known
  deep_link       text,                    -- affiliate-wrapped booking link
  fetched_at      timestamptz not null default now(),
  -- NULLS NOT DISTINCT (PG15+) so one-way rows (return_date null) still dedupe
  -- and upsert cleanly via onConflict on this column list.
  constraint flight_prices_route_uniq
    unique nulls not distinct (origin_iata, dest_iata, depart_date, return_date)
);

create index if not exists flight_prices_fetched_idx
  on public.flight_prices (fetched_at);

-- RLS on. Service-role only (no anon policies) — same posture as the other
-- cache tables. The new search engine reads/writes via the service client.
alter table public.flight_prices enable row level security;
