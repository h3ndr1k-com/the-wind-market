-- 019_trending_snapshot.sql
-- Persisted worldwide Trending row: rideable next-3-days ranking, one row
-- per sport. Homepage SSR and GET /api/trending read this instead of
-- re-ranking on every request. The GitHub Action refresh-trending.mjs
-- upserts every 3 days; a failed scan leaves the previous row in place.

create table if not exists public.trending_snapshot (
  sport text primary key,
  cards jsonb not null,
  computed_at timestamptz not null default now(),
  valid_until timestamptz not null
);

alter table public.trending_snapshot enable row level security;

-- Public read: the homepage is unauthenticated. Writes stay service-role only.
drop policy if exists trending_snapshot_read on public.trending_snapshot;
create policy trending_snapshot_read
  on public.trending_snapshot
  for select
  using (true);
