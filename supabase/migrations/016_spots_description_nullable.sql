-- Spots catalogue migration: code file (spots-data.ts, 416 spots) becomes the
-- source of truth for public.spots. The code data has no per-spot description,
-- so description is made nullable; the app generates spot meta descriptions in
-- code. Also forward-compatible with the OSM ingest, which leaves enrichment
-- fields NULL.
ALTER TABLE spots ALTER COLUMN description DROP NOT NULL;
