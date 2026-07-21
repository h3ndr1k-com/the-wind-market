-- Spots catalogue migration: code file (spots-data.ts, 416 spots) becomes the
-- source of truth for public.spots. The code data has no per-spot description,
-- so description is made nullable; the app generates spot meta descriptions in
-- code. Also forward-compatible with the OSM ingest, which leaves enrichment
-- fields NULL.
--
-- The `spots` table is provisioned + seeded OUT OF BAND from spots-data.ts (it
-- is not created by a numbered migration — the code file is the source of
-- truth, pushed by a sync script). A Supabase Preview branch rebuilt from
-- migration files alone therefore has no `spots` table, so this ALTER is
-- guarded: it applies wherever `spots` exists (prod, staging) and is a clean
-- no-op on a migrations-only preview DB.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'spots'
  ) THEN
    ALTER TABLE public.spots ALTER COLUMN description DROP NOT NULL;
  END IF;
END $$;
