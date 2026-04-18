// Notification trigger evaluation.
//
// These functions decide WHEN a notification should fire for a user based on
// their NotificationPreferences. The UI is already wired; the business rules
// here shape the whole "wind alerts" / "flight deal alerts" product.
//
// Design note: keep these functions pure + deterministic. No side effects, no
// network — the caller (a future cron job or webhook) handles delivery.

import { HourlyWind, NotificationPreferences, FlightPrice } from "@/types";

export interface WindNotification {
  reason: string;             // human-readable, e.g. "22kt avg Tue-Thu at Tarifa"
  peakKts: number;
  kiteableHours: number;
}

export interface FlightNotification {
  reason: string;             // human-readable, e.g. "AMS→FUE dropped to $142"
  priceUsd: number;
}

/**
 * Should we notify the user about a wind window at a spot they watch?
 *
 * TODO (Hendrik): implement this. A few product questions to answer here:
 *   1. Does the forecast need to pass the threshold for N consecutive hours,
 *      or is N kiteable hours total across the window enough?
 *   2. Do we weight direction (onshore/side-shore) or only speed?
 *   3. Should the threshold scale by skill level (beginner 12kt, pro 20kt+)?
 *   4. How do we avoid spamming — once per spot per week? Only on new peaks?
 *
 * The function should return null when no alert is warranted, otherwise a
 * WindNotification describing WHY we're firing.
 */
export function shouldNotifyWind(
  _forecast: HourlyWind[],
  _prefs: NotificationPreferences
): WindNotification | null {
  // TODO: implement trigger logic (5-10 lines).
  // Reference: _prefs.windThresholdKts is the user's minimum "good wind".
  return null;
}

/**
 * Should we notify the user about a flight deal to a watched airport?
 *
 * TODO (Hendrik): implement this. Product questions:
 *   1. Is "cheap" absolute (under $X) or relative (Y% below the 30-day median)?
 *   2. Do we only alert when wind is ALSO good on the arrival dates, or any time?
 *   3. How do we avoid double-firing the same deal twice?
 */
export function shouldNotifyFlightDeal(
  _offer: FlightPrice,
  _prefs: NotificationPreferences
): FlightNotification | null {
  // TODO: implement trigger logic (5-10 lines).
  // Reference: _prefs.maxFlightPriceUsd is the user's ceiling (null = no cap).
  return null;
}
