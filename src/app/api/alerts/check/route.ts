// src/app/api/alerts/check/route.ts
// Vercel Cron endpoint: evaluate every due alert once a day.
//
// Authentication: CRON_SECRET is required. Vercel Cron sends
// `Authorization: Bearer <CRON_SECRET>`. Manual callers must send the same
// bearer. Missing secret or a spoofed `x-vercel-cron` header is rejected.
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
import { resolveSpotId } from "@/lib/spot-aliases";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import {
  calculateWindValueScore,
  groupForecastByDay,
  isDayKiteableAt,
} from "@/lib/scoring";
import { renderAlertEmail, sendEmail } from "@/lib/email";
import { authorizeCron } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SNOOZE_DAYS = 3;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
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
        // The map is keyed by current ids; alerts may store a retired one.
        const spot = spotById.get(resolveSpotId(alert.spotId));
        if (!spot) continue;

        // Price check (only when user set a price threshold)
        let currentPriceUsd: number | null = null;
        if (alert.priceThresholdUsd != null) {
          const result = await fetchCheapestPrice(
            alert.origin,
            alert.destination,
            alert.departDate,
            alert.returnDate === alert.departDate
              ? undefined
              : alert.returnDate,
            1,
            "USD"
          );
          if (result.price) currentPriceUsd = parseFloat(result.price.amount);
        }

        // Wind Value check (only when user set a wind threshold)
        let currentWindValueStars: number | null = null;
        if (alert.minWindValueStars != null) {
          const hourly = (forecasts.get(spot.id) ?? []).filter(h => {
            const day = h.time.slice(0, 10);
            return day >= alert.departDate && (alert.returnDate === alert.departDate
              ? day === alert.departDate : day < alert.returnDate);
          });
          if (hourly.length > 0) {
            const days = groupForecastByDay(hourly, "kite", spot.id);
            const minWindKts = 15; // baseline kite floor — alerts use default
            const kiteableDays = days.filter((d) => isDayKiteableAt(d, spot.id, minWindKts)).length;
            const totalDays = days.length;
            const kiteableDaysPct =
              totalDays > 0 ? (kiteableDays / totalDays) * 100 : 0;
            const rideableHoursPct =
              (days.reduce((sum, d) => sum + d.kiteableHours, 0) /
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
