// src/app/api/alerts/check/route.ts
// Vercel Cron endpoint: evaluate every due alert once a day.
//
// Authentication: Vercel Cron includes `Authorization: Bearer <CRON_SECRET>`
// when it fires a scheduled function (if CRON_SECRET is set in env). For
// local/manual invocation, callers must supply the same bearer.
//
// Flow per alert:
//   1. Look up spot by id (from spots-data.ts).
//   2. Fetch live Duffel price for origin → destination + dates.
//   3. Fetch wind forecast for the spot, compute Wind Value stars.
//   4. If (price ≤ threshold) OR (stars ≥ threshold), send email + snooze.
//
// Runs once per day; snooze is 3 days so users aren't spammed while a
// flight stays cheap.

import { NextRequest, NextResponse } from "next/server";
import { listAlertsDue, snoozeAlert } from "@/lib/alerts";
import { getSpotBySlug } from "@/lib/spots-db";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import {
  calculateWindValueScore,
  groupForecastByDay,
  isDayKiteable,
} from "@/lib/scoring";
import { renderAlertEmail, sendEmail } from "@/lib/email";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SNOOZE_DAYS = 3;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  // If no secret is configured, we only allow requests from Vercel's cron
  // infra (which sets `x-vercel-cron`). For local dev/testing, set
  // CRON_SECRET and pass it as Authorization: Bearer.
  const header = request.headers.get("authorization") ?? "";
  if (secret) return header === `Bearer ${secret}`;
  return request.headers.get("x-vercel-cron") === "1";
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  let evaluated = 0;
  let fired = 0;
  let errors = 0;

  try {
    const alerts = await listAlertsDue();
    if (alerts.length === 0) {
      return NextResponse.json({
        ok: true,
        evaluated: 0,
        fired: 0,
        durationMs: Date.now() - startedAt,
      });
    }

    // Batch-fetch all forecasts we'll need, since fetchAllWindForecasts
    // caches per-spot anyway. Pass only the spots referenced by alerts.
    const uniqueSpotIds = [...new Set(alerts.map((a) => a.spotId))];
    const spots = await Promise.all(uniqueSpotIds.map((id) => getSpotBySlug(id)));
    const spotById = new Map(
      spots.filter((s): s is NonNullable<typeof s> => s !== null).map((s) => [s.id, s])
    );
    const forecasts = await fetchAllWindForecasts(
      spots.filter((s): s is NonNullable<typeof s> => s !== null)
    );

    for (const alert of alerts) {
      evaluated += 1;
      try {
        const spot = spotById.get(alert.spotId);
        if (!spot) continue;

        // Price check (only when user set a price threshold)
        let currentPriceUsd: number | null = null;
        if (alert.priceThresholdUsd != null) {
          const result = await fetchCheapestPrice(
            alert.origin,
            alert.destination,
            alert.departEarliest,
            alert.departLatest === alert.departEarliest
              ? undefined
              : alert.departLatest,
            1,
            "USD"
          );
          if (result.price) currentPriceUsd = parseFloat(result.price.amount);
        }

        // Wind Value check (only when user set a wind threshold)
        let currentWindValueStars: number | null = null;
        if (alert.minWindValueStars != null) {
          const hourly = forecasts.get(spot.id) ?? [];
          if (hourly.length > 0) {
            const days = groupForecastByDay(hourly);
            const minWindKts = 15; // baseline kite floor — alerts use default
            const kiteableDays = days.filter((d) => isDayKiteable(d, minWindKts)).length;
            const totalDays = days.length;
            const kiteableDaysPct =
              totalDays > 0 ? (kiteableDays / totalDays) * 100 : 0;
            const rideableHoursPct =
              (days.reduce(
                (sum, d) => sum + d.daytime.filter((h) => h.windSpeedKts >= minWindKts).length,
                0
              ) /
                Math.max(1, days.reduce((sum, d) => sum + d.daytime.length, 0))) *
              100;
            const avgWindKts =
              days.reduce((sum, d) => sum + d.avgSpeedKts, 0) / Math.max(1, days.length);

            const score = calculateWindValueScore({
              avgWindKts,
              rideableHoursPct,
              estimatedFlightCost: currentPriceUsd,
              kiteableDaysPct,
            });
            currentWindValueStars = score.stars;
          }
        }

        const priceHit =
          alert.priceThresholdUsd != null &&
          currentPriceUsd != null &&
          currentPriceUsd <= alert.priceThresholdUsd;
        const windHit =
          alert.minWindValueStars != null &&
          currentWindValueStars != null &&
          currentWindValueStars >= alert.minWindValueStars;

        if (!priceHit && !windHit) continue;

        // Fire the email.
        const baseUrl =
          process.env.NEXT_PUBLIC_SITE_URL ||
          `https://${process.env.VERCEL_URL ?? "kite-app.vercel.app"}`;
        const spotUrl = `${baseUrl}/spots/${spot.id}`;
        const bookUrl = `https://www.skyscanner.net/transport/flights/${alert.origin.toLowerCase()}/${alert.destination.toLowerCase()}/`;
        const { subject, html, text } = renderAlertEmail({
          spotName: spot.name,
          spotCountry: spot.country,
          origin: alert.origin,
          destination: alert.destination,
          priceUsd: currentPriceUsd,
          priceThresholdUsd: alert.priceThresholdUsd,
          windValueStars: currentWindValueStars,
          minWindValueStars: alert.minWindValueStars,
          spotUrl,
          bookUrl,
        });

        const result = await sendEmail({ to: alert.email, subject, html, text });
        if (result.ok) {
          fired += 1;
          await snoozeAlert(alert.id, SNOOZE_DAYS);
        } else {
          errors += 1;
        }
      } catch (err) {
        errors += 1;
        console.error(
          `Alert ${alert.id} evaluation failed:`,
          err instanceof Error ? err.message : err
        );
      }
    }

    return NextResponse.json({
      ok: true,
      evaluated,
      fired,
      errors,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    console.error("Cron failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "cron_failed", message: err instanceof Error ? err.message : "unknown" },
      { status: 500 }
    );
  }
}
