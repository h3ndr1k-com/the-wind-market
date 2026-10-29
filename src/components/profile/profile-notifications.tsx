"use client";

import { formatWindScoreDisplay } from "@/lib/format-wind-score";
import { NotificationChannel, UserProfile } from "@/types";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

const CHANNELS: { id: NotificationChannel; label: string; icon: string; hint: string }[] = [
  { id: "email", label: "Email", icon: "mail", hint: "Uses the email above" },
  { id: "sms", label: "SMS / Phone", icon: "phone", hint: "Uses the phone above" },
];

export function ProfileNotifications({ profile, onChange }: Props) {
  const { notifications } = profile;

  const toggleChannel = (ch: NotificationChannel) => {
    const has = notifications.channels.includes(ch);
    const next = has
      ? notifications.channels.filter((c) => c !== ch)
      : [...notifications.channels, ch];
    onChange({ notifications: { ...notifications, channels: next } });
  };

  const setField = <K extends keyof typeof notifications>(key: K, value: (typeof notifications)[K]) =>
    onChange({ notifications: { ...notifications, [key]: value } });

  const ALERT_TYPES: {
    key: "alertWind" | "alertWindValue" | "alertFlight";
    label: string;
    icon: string;
    hint: string;
  }[] = [
    {
      key: "alertWind",
      label: "Best Wind",
      icon: "air",
      hint: "When the forecast meets both your % chance and kts thresholds.",
    },
    {
      key: "alertWindValue",
      label: "Best Wind Value",
      icon: "savings",
      hint: "When wind + flight price together cross your stars threshold.",
    },
    {
      key: "alertFlight",
      label: "Lowest Flight Price",
      icon: "flight",
      hint: "When a flight to your watched airport drops below your ceiling.",
    },
  ];

  return (
    <section id="alerts" className="glass-card rounded-2xl p-6 scroll-mt-24">
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
        Alerts
      </h2>
      <p className="text-sm text-on-surface-variant/70 mb-5">
        Get pinged when wind looks good at a spot you love — or when flights to
        your favorite zones drop below your target price.
      </p>

      <div className="mb-5">
        <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
          Alert types
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
          {ALERT_TYPES.map((a) => {
            const active = notifications[a.key];
            return (
              <button
                key={a.key}
                onClick={() => setField(a.key, !active)}
                className={`flex flex-col items-start gap-1 px-4 py-3 rounded-xl text-left transition-all border ${
                  active
                    ? "bg-primary/10 border-primary/40 text-primary"
                    : "bg-surface-container border-outline-variant/20 text-on-surface-variant hover:border-primary/20"
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span className="material-symbols-outlined text-[18px]">{a.icon}</span>
                  {a.label}
                </span>
                {a.hint && (
                  <span className="text-[10px] text-on-surface-variant/70 leading-snug">
                    {a.hint}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-5">
        <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
          Delivery
        </span>
        <div className="flex flex-wrap gap-2 mt-2">
          {CHANNELS.map((c) => {
            const active = notifications.channels.includes(c.id);
            return (
              <button
                key={c.id}
                onClick={() => toggleChannel(c.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all border ${
                  active
                    ? "bg-primary/10 border-primary/40 text-primary"
                    : "bg-surface-container border-outline-variant/20 text-on-surface-variant hover:border-primary/20"
                }`}
                title={c.hint}
              >
                <span className="material-symbols-outlined text-[18px]">{c.icon}</span>
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-3 md:col-span-2">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Best wind alert — fire when both thresholds are met
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 bg-surface-container/40 rounded-xl px-4 py-3">
              <span className="text-[11px] text-on-surface-variant/80">
                Min % of forecast days that must be kiteable
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={notifications.windThresholdPct}
                  onChange={(e) => setField("windThresholdPct", Number(e.target.value))}
                  className="flex-1 accent-primary cursor-grab active:cursor-grabbing"
                />
                <span className="text-sm font-bold text-primary w-14 text-right">
                  {notifications.windThresholdPct}%
                </span>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 bg-surface-container/40 rounded-xl px-4 py-3">
              <span className="text-[11px] text-on-surface-variant/80">
                Min wind speed that counts as kiteable
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={10}
                  max={35}
                  step={1}
                  value={notifications.windThresholdKts}
                  onChange={(e) => setField("windThresholdKts", Number(e.target.value))}
                  className="flex-1 accent-primary cursor-grab active:cursor-grabbing"
                />
                <span className="text-sm font-bold text-primary w-14 text-right">
                  {notifications.windThresholdKts} kt
                </span>
              </div>
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Airport for flight deals
          </span>
          <input
            value={notifications.watchAirport}
            onChange={(e) => setField("watchAirport", e.target.value.toUpperCase().slice(0, 3))}
            placeholder={profile.homeAirport || "AMS"}
            maxLength={3}
            className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors uppercase tracking-widest"
          />
        </label>

        <label className="flex flex-col gap-1.5 md:col-span-2">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Flight price ceiling (USD) — leave blank for any deal
          </span>
          <input
            type="number"
            min={0}
            value={notifications.maxFlightPriceUsd ?? ""}
            onChange={(e) =>
              setField("maxFlightPriceUsd", e.target.value === "" ? null : Number(e.target.value))
            }
            placeholder="300"
            className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5 md:col-span-2">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Wind value alert — fire at or above
          </span>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={5}
              step={0.5}
              value={notifications.minWindValueStars}
              onChange={(e) => setField("minWindValueStars", Number(e.target.value))}
              className="flex-1 accent-primary cursor-grab active:cursor-grabbing"
            />
            <span className="text-sm font-bold text-primary w-16 text-right">
              {formatWindScoreDisplay(notifications.minWindValueStars)} ★
            </span>
          </div>
        </label>
      </div>
    </section>
  );
}
