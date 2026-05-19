-- 003_flight_price_cache.sql
-- L2 persistent cache for Duffel flight prices. Survives Vercel cold starts
-- so /deals shows prices instantly after the first user-of-day-per-route.
-- TTL is 24h, enforced by the application via expires_at.

create table if not exists public.flight_price_cache (
  route_key text primary key,
  origin text not null,
  destination text not null,
  depart date not null,
  return_date date,
  payload jsonb not null,           -- the full FlightPrice object
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists flight_price_cache_expires_idx
  on public.flight_price_cache (expires_at);

-- RLS on. No policies for anon — only the service_role key (server-only,
-- used by /api/flights/price and the cron pre-warm job) can read/write.
alter table public.flight_price_cache enable row level security;
