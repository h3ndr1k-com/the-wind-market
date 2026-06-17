"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useProfile } from "@/hooks/useProfile";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import type { UserAlert } from "@/types";

export function AlertsClient() {
  const { profile, mounted } = useProfile();
  const [alerts, setAlerts] = useState<UserAlert[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // True when we have an email but no manage-token in this browser — listing
  // requires the per-email token minted at alert-creation time (IDOR fix).
  const [noToken, setNoToken] = useState(false);

  const email = profile?.email?.trim().toLowerCase() ?? "";

  useEffect(() => {
    if (!mounted) return;
    if (!email) {
      setAlerts([]);
      return;
    }
    const token = localStorage.getItem(`alertToken:${email}`);
    if (!token) {
      // No token on this device → can't authorize a list. Common when the
      // user set their email but created alerts elsewhere.
      setNoToken(true);
      setAlerts([]);
      return;
    }
    setNoToken(false);
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(
          `/api/alerts?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { alerts: UserAlert[] };
        if (!cancelled) setAlerts(json.alerts);
      } catch (err) {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [email, mounted]);

  async function deleteAlert(id: string) {
    if (!email) return;
    const token = localStorage.getItem(`alertToken:${email}`);
    if (!token) return;
    try {
      const res = await fetch(
        `/api/alerts/${id}?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setAlerts((prev) => (prev ? prev.filter((a) => a.id !== id) : prev));
      }
    } catch (err) {
      // Stale state will show until next reload — still log so repeated failures surface.
      console.warn("[alerts] delete failed", err);
    }
  }

  if (!mounted) {
    return (
      <>
        <TopNav />
        <main className="pt-24 pb-32 px-6 md:px-12">
          <div className="h-8 w-48 bg-surface-container/50 rounded animate-pulse mb-6" />
        </main>
      </>
    );
  }

  return (
    <>
      <TopNav />
      <main className="pt-24 pb-32">
        <div className="px-6 md:px-12 mb-8">
          <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
            Your Alerts
          </h1>
          <p className="text-sm text-on-surface-variant/70 max-w-xl">
            We&rsquo;ll email you when a flight drops below your price ceiling
            or a spot&rsquo;s Wind Value reaches your target. Checked once a
            day.
          </p>
        </div>

        <div className="px-6 md:px-12">
          {!email && (
            <div className="rounded-2xl bg-surface-container p-8 border border-outline-variant/20 max-w-xl">
              <p className="text-on-surface mb-4">
                Set your email in Profile first — that&rsquo;s where we send
                alerts.
              </p>
              <Link
                href="/profile"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-on-primary font-bold text-[11px] uppercase tracking-widest"
              >
                <span className="material-symbols-outlined text-sm">mail</span>
                Open Profile
              </Link>
            </div>
          )}

          {email && noToken && (
            <div className="rounded-2xl bg-surface-container p-8 border border-outline-variant/20 max-w-xl">
              <p className="text-on-surface mb-1 font-semibold">
                Manage your alerts from the device you created them on.
              </p>
              <p className="text-sm text-on-surface-variant">
                For your privacy, alerts are tied to a key stored in your
                browser. Create an alert from any{" "}
                <Link href="/deals" className="text-primary underline">
                  spot
                </Link>{" "}
                on this device and it&rsquo;ll appear here.
              </p>
            </div>
          )}

          {email && !noToken && loading && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 bg-surface-container/50 rounded-xl animate-pulse"
                />
              ))}
            </div>
          )}

          {email && error && (
            <div className="rounded-xl bg-error-container/20 border border-error/30 p-4 text-sm text-error">
              Failed to load alerts: {error}
            </div>
          )}

          {email && !noToken && !loading && alerts && alerts.length === 0 && (
            <div className="rounded-2xl bg-surface-container p-8 border border-outline-variant/20 max-w-xl">
              <p className="text-on-surface mb-1 font-semibold">
                No active alerts yet.
              </p>
              <p className="text-sm text-on-surface-variant">
                Browse the{" "}
                <Link href="/deals" className="text-primary underline">
                  deals page
                </Link>{" "}
                or open any spot and tap &ldquo;Alert me&rdquo; to create one.
              </p>
            </div>
          )}

          {email && alerts && alerts.length > 0 && (
            <ul className="space-y-3 max-w-3xl">
              {alerts.map((alert) => (
                <li
                  key={alert.id}
                  className="bg-surface-container rounded-xl p-5 border border-outline-variant/20 flex items-start justify-between gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/spots/${alert.spotId}`}
                      className="font-headline font-bold text-on-surface hover:text-primary transition-colors"
                    >
                      {alert.spotId
                        .replace(/-/g, " ")
                        .replace(/\b\w/g, (c) => c.toUpperCase())}
                    </Link>
                    <div className="text-xs text-on-surface-variant mt-1">
                      {alert.origin} → {alert.destination} ·{" "}
                      {alert.departEarliest}
                      {alert.departLatest !== alert.departEarliest &&
                        ` – ${alert.departLatest}`}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {alert.priceThresholdUsd != null && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest bg-primary/10 text-primary px-2 py-1 rounded border border-primary/30">
                          <span className="material-symbols-outlined text-xs">
                            flight_takeoff
                          </span>
                          ≤ ${alert.priceThresholdUsd}
                        </span>
                      )}
                      {alert.minWindValueStars != null && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest bg-tertiary/10 text-tertiary px-2 py-1 rounded border border-tertiary/30">
                          <span className="material-symbols-outlined text-xs">
                            star
                          </span>
                          ≥ {alert.minWindValueStars}★
                        </span>
                      )}
                      {alert.snoozedUntil &&
                        new Date(alert.snoozedUntil) > new Date() && (
                          <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-widest text-outline">
                            <span className="material-symbols-outlined text-xs">
                              snooze
                            </span>
                            snoozed
                          </span>
                        )}
                    </div>
                  </div>
                  <button
                    onClick={() => deleteAlert(alert.id)}
                    className="text-xs text-on-surface-variant/60 hover:text-error transition-colors"
                    aria-label="Delete alert"
                  >
                    <span className="material-symbols-outlined">close</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
