// src/lib/alerts.ts
// SERVER-ONLY: Supabase-backed CRUD for deal alerts.
// Uses the service-role client so we can read/write without depending on
// a user session. The API routes + cron call through here.

import { createServiceClient } from "@/lib/supabase/server";
import type { CreateUserAlertInput, UserAlert } from "@/types";

// DB row (snake_case) → domain type (camelCase).
interface UserAlertRow {
  id: string;
  email: string;
  spot_id: string;
  origin: string;
  destination: string;
  depart_earliest: string;
  depart_latest: string;
  price_threshold_usd: number | null;
  min_wind_value_stars: number | null;
  active: boolean;
  snoozed_until: string | null;
  last_triggered_at: string | null;
  created_at: string;
}

function rowToAlert(row: UserAlertRow): UserAlert {
  return {
    id: row.id,
    email: row.email,
    spotId: row.spot_id,
    origin: row.origin,
    destination: row.destination,
    // Legacy column names predate the exact-trip alert contract. They store
    // one outbound date and one return date, not the bounds of a date window.
    departDate: row.depart_earliest,
    returnDate: row.depart_latest,
    priceThresholdUsd:
      row.price_threshold_usd == null ? null : Number(row.price_threshold_usd),
    minWindValueStars:
      row.min_wind_value_stars == null ? null : Number(row.min_wind_value_stars),
    active: row.active,
    snoozedUntil: row.snoozed_until,
    lastTriggeredAt: row.last_triggered_at,
    createdAt: row.created_at,
  };
}

export async function createAlert(input: CreateUserAlertInput): Promise<UserAlert> {
  if (input.priceThresholdUsd == null && input.minWindValueStars == null) {
    throw new Error(
      "At least one of priceThresholdUsd or minWindValueStars must be set"
    );
  }

  const client = createServiceClient();
  const { data, error } = await client
    .from("user_alerts")
    .insert({
      email: input.email.trim().toLowerCase(),
      spot_id: input.spotId,
      origin: input.origin.toUpperCase(),
      destination: input.destination.toUpperCase(),
      depart_earliest: input.departDate,
      depart_latest: input.returnDate,
      price_threshold_usd: input.priceThresholdUsd,
      min_wind_value_stars: input.minWindValueStars,
    })
    .select("*")
    .single();

  if (error) throw error;
  return rowToAlert(data as UserAlertRow);
}

export async function listAlertsForEmail(email: string): Promise<UserAlert[]> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("user_alerts")
    .select("*")
    .eq("email", email.trim().toLowerCase())
    .eq("active", true)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data as UserAlertRow[]).map(rowToAlert);
}

export async function deactivateAlert(
  id: string,
  email: string
): Promise<void> {
  const client = createServiceClient();
  // Soft-delete: flip `active` to false. Keeps the audit trail for debugging
  // a "why did I get this email?" report. Also email-match protects against
  // one user's ID being used to delete another user's alert.
  const { error } = await client
    .from("user_alerts")
    .update({ active: false })
    .eq("id", id)
    .eq("email", email.trim().toLowerCase());

  if (error) throw error;
}

/**
 * Cron helper: fetch every alert that's due for evaluation (active + not
 * currently snoozed). Uses the `user_alerts_due` view for simplicity.
 */
export async function listAlertsDue(): Promise<UserAlert[]> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("user_alerts_due")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data as UserAlertRow[]).map(rowToAlert);
}

/**
 * Cron helper: record that an alert just fired. Snooze for the given days
 * so we don't re-ping the user tomorrow for the same still-cheap flight.
 */
export async function snoozeAlert(
  id: string,
  snoozeDays: number
): Promise<void> {
  const snoozedUntil = new Date(
    Date.now() + snoozeDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const client = createServiceClient();
  const { error } = await client
    .from("user_alerts")
    .update({
      snoozed_until: snoozedUntil,
      last_triggered_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) throw error;
}
