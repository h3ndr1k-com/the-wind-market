-- 008_fix_set_updated_at_search_path.sql
-- Fixes Supabase security lint: "Function Search Path Mutable" on set_updated_at.
-- A mutable search_path means a rogue schema prepended to search_path could
-- shadow pg_catalog functions. Locking it to the empty string forces fully-
-- qualified resolution and eliminates the attack surface.
-- Run via `supabase db push` or paste into Supabase Dashboard → SQL Editor.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
