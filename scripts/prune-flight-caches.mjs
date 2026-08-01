#!/usr/bin/env node
// Soft-prunes expired/old flight cache rows via the SECURITY DEFINER RPC
// `public.prune_expired_flight_caches()` (migration 017).
//
// Retention (soft — never deletes fresh rows):
//   flight_price_cache:     expires_at < now() - 7 days
//   flight_prices:          fetched_at < now() - 7 days
//   flight_price_history:   fetched_at < now() - 90 days
//
// Run via:  node scripts/prune-flight-caches.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Not scheduled by default — wire to cron when cache volume warrants it.

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY",
  );
  process.exit(1);
}

const supabase = createClient(url, key);

const { data, error } = await supabase.rpc("prune_expired_flight_caches");

if (error) {
  console.error("prune_expired_flight_caches failed:", error.message);
  process.exit(1);
}

console.log("Pruned flight caches:", JSON.stringify(data, null, 2));
