"use client";

import { Preferences, UserProfile, WindSpeedUnit } from "@/types";
import { CURRENCIES } from "@/lib/currencies";
import { windUnitName } from "@/lib/units";
import { useCurrency } from "@/hooks/useCurrency";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

const WIND_UNIT_OPTIONS: { id: WindSpeedUnit; label: string; hint: string }[] = [
  { id: "knots", label: "Knots", hint: "Native kiter unit" },
  { id: "mph", label: "MPH", hint: "Miles per hour" },
  { id: "kmh", label: "km/h", hint: "Kilometers per hour" },
];

export function ProfilePreferences({ profile, onChange }: Props) {
  const prefs = profile.preferences;
  // Use the same resolver the rest of the app uses, so the picker label
  // always reflects what would actually be applied. The hook also gives
  // us a signalLabel ("from your locale (en-CA)" / "from origin YUL")
  // that we surface below the dropdown.
  const { currency: resolvedCurrency, signalLabel } = useCurrency();

  const setPref = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    onChange({ preferences: { ...prefs, [key]: value } });

  // The "Auto" placeholder shows what would resolve if the user clears the
  // explicit choice. We *force* the auto-resolution by pretending preference
  // is null — useCurrency already returns that exact value when no profile
  // override is set, so we just read it directly.
  const autoCurrency = prefs.currency ? null : resolvedCurrency;
  const autoSignal = prefs.currency ? "" : signalLabel;
  const autoLabel = autoCurrency
    ? `Auto · ${autoCurrency}${autoSignal ? ` (${autoSignal})` : ""}`
    : `Auto · resolved when needed`;

  // Sort once per render — catalog order is by global volume, but the picker
  // reads better alphabetized by code.
  const sortedCurrencies = [...CURRENCIES].sort((a, b) =>
    a.code.localeCompare(b.code)
  );

  return (
    <section id="preferences" className="glass-card rounded-2xl p-6 scroll-mt-24">
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
        Preferences
      </h2>
      <p className="text-sm text-on-surface-variant/70 mb-5">
        How prices and wind speeds are shown across the app.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Currency
          </span>
          <select
            value={prefs.currency ?? ""}
            onChange={(e) =>
              setPref("currency", e.target.value === "" ? null : e.target.value)
            }
            className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors"
          >
            {/* The Auto option is prefixed with → so it visually doesn't look
                like just another currency in the list. Otherwise users can
                accidentally select an explicit currency that matches their
                current auto-derived one (e.g. picking "EUR — Euro" while on
                AMS origin) and lock in an override that doesn't follow when
                they switch origin. */}
            <option value="">→ {autoLabel}</option>
            <option value="" disabled>──────────</option>
            {sortedCurrencies.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name} ({c.symbol})
              </option>
            ))}
          </select>
          <span className="text-[11px] text-on-surface-variant/60 leading-snug">
            {prefs.currency
              ? `Locked to ${prefs.currency}. Picking the top "Auto" option follows your home base, browser locale, and origin airport.`
              : "Auto: prefers your home base, then browser locale, then origin airport. Pick a currency below to override."}
          </span>
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Wind speed unit
          </span>
          <div className="grid grid-cols-3 gap-2">
            {WIND_UNIT_OPTIONS.map((opt) => {
              const active = prefs.windSpeedUnit === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPref("windSpeedUnit", opt.id)}
                  title={windUnitName(opt.id)}
                  className={`flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-xl text-left transition-all border ${
                    active
                      ? "bg-primary/10 border-primary/40 text-primary"
                      : "bg-surface-container border-outline-variant/20 text-on-surface-variant hover:border-primary/20"
                  }`}
                >
                  <span className="text-sm font-bold">{opt.label}</span>
                  <span className="text-[10px] text-on-surface-variant/70 leading-snug">
                    {opt.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
