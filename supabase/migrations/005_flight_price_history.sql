-- 005_flight_price_history.sql
-- Historical log of every Duffel/Amadeus price fetch. Powers rolling-median
-- deal detection (HIST-02..04). Every row is one observation of the
-- (origin, destination, depart, returnDate, adults, currency) tuple's price
-- at fetched_at — multiple rows accumulate over time so the rolling window
-- is real data, not a single point.

create table if not exists public.flight_price_history (
  id bigserial primary key,
  origin text not null,
  destination text not null,
  depart date not null,
  return_date date,
  adults int not null default 1,
  currency text not null,
  amount numeric(10, 2) not null,
  fetched_at timestamptz not null default now(),
  source text not null   -- "duffel" | "amadeus" | "mock" — median computation filters mock
);

-- Primary scan path for getRollingMedian(origin, destination, windowDays):
-- WHERE origin=? AND destination=? AND fetched_at >= now()-INTERVAL '30 days'.
create index if not exists flight_price_history_route_time_idx
  on public.flight_price_history (origin, destination, fetched_at desc);

-- Secondary index for cleanup jobs that prune entries older than 90 days.
create index if not exists flight_price_history_fetched_at_idx
  on public.flight_price_history (fetched_at);

-- RLS on, no anon policies. Service-role only — same pattern as the L2
-- caches (003, 004).
alter table public.flight_price_history enable row level security;
