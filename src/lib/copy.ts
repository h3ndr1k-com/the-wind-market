import { formatWindScoreDisplay } from "@/lib/format-wind-score";

// Shared UX strings. Kept here so product copy tweaks don't require hunting
// through components.

export const WIND_VALUE_LABEL = "Wind Value";

export const ALERT_CTA_COPY = "Get notified when a 4★+ deal appears";

// Target shape for a delivered push notification when the alert engine ships.
// Example:
//   🌬️ Dakhla · 4.8★ Wind Value
//   Flight dropped to $680 (usually $1,400)
//   11 rideable days in your window
//   → Book now
export interface DealNotificationCopy {
  spotName: string;
  stars: number;              // 0-5, one decimal
  flightPrice: string;        // formatted, e.g. "$680"
  typicalPrice: string;       // formatted, e.g. "$1,400"
  rideableDays: number;
}

export function renderDealNotification(input: DealNotificationCopy): string[] {
  return [
    `🌬️ ${input.spotName} · ${formatWindScoreDisplay(input.stars)}★ Wind Value`,
    `Flight dropped to ${input.flightPrice} (usually ${input.typicalPrice})`,
    `${input.rideableDays} rideable days in your window`,
    `→ Book now`,
  ];
}
