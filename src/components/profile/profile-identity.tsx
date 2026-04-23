"use client";

import { useMemo, useState } from "react";
import { UserProfile } from "@/types";
import { suggestAirports, CityAirport } from "@/lib/city-airports";
import { PHONE_COUNTRIES, PhoneCountry } from "@/lib/phone-countries";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

// Parse an existing phone string back into {dial, rest}. When a user types
// "+1 514 555 1234" we want the country picker to show Canada + "514 555 1234"
// in the text field. Falls back to "+1" when we can't detect.
function splitPhone(phone: string): { dial: string; local: string } {
  const trimmed = phone.trim();
  if (!trimmed) return { dial: "+1", local: "" };
  // Sort by dial length desc so "+353" wins over "+3"
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
  for (const c of sorted) {
    if (trimmed.startsWith(c.dial)) {
      return { dial: c.dial, local: trimmed.slice(c.dial.length).trim() };
    }
  }
  return { dial: "+1", local: trimmed };
}

export function ProfileIdentity({ profile, onChange }: Props) {
  const [homeQuery, setHomeQuery] = useState(profile.homeBase);
  const [showSuggest, setShowSuggest] = useState(false);

  const airportMatches = useMemo(
    () => suggestAirports(homeQuery),
    [homeQuery]
  );

  const { dial, local } = useMemo(() => splitPhone(profile.phone), [profile.phone]);

  const pickCity = (match: CityAirport) => {
    onChange({
      homeBase: `${match.city}, ${match.country}`,
      // Only auto-fill the airport if the user hasn't set a custom one.
      homeAirport: profile.homeAirport || match.iata,
    });
    setHomeQuery(`${match.city}, ${match.country}`);
    setShowSuggest(false);
  };

  const setDial = (d: string) => {
    onChange({ phone: `${d} ${local}`.trim() });
  };
  const setLocal = (v: string) => {
    onChange({ phone: `${dial} ${v}`.trim() });
  };

  const country: PhoneCountry =
    PHONE_COUNTRIES.find((c) => c.dial === dial) ?? PHONE_COUNTRIES[0];

  return (
    <section className="glass-card rounded-2xl p-6">
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
        Who You Are
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Name">
          <input
            value={profile.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Hendrik"
            className={inputCls}
          />
        </Field>

        {/* Home base with inline autocomplete → auto-fills airport */}
        <Field label="Home base (city)">
          <div className="relative">
            <input
              value={homeQuery}
              onChange={(e) => {
                setHomeQuery(e.target.value);
                onChange({ homeBase: e.target.value });
                setShowSuggest(true);
              }}
              onFocus={() => setShowSuggest(true)}
              onBlur={() => setTimeout(() => setShowSuggest(false), 150)}
              placeholder="Montreal"
              className={inputCls}
            />
            {showSuggest && airportMatches.length > 0 && (
              <ul className="absolute z-10 left-0 right-0 top-full mt-1 bg-surface-container-highest border border-outline-variant/30 rounded-xl shadow-lg overflow-hidden">
                {airportMatches.map((m) => (
                  <li key={m.iata}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pickCity(m)}
                      className="w-full px-4 py-2.5 text-left text-sm hover:bg-primary/10 flex items-center justify-between"
                    >
                      <span>
                        {m.city},{" "}
                        <span className="text-on-surface-variant">{m.country}</span>
                      </span>
                      <span className="text-[10px] uppercase tracking-widest font-bold text-primary">
                        {m.iata}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>

        <Field label="Home airport (IATA)">
          <input
            value={profile.homeAirport}
            onChange={(e) =>
              onChange({ homeAirport: e.target.value.toUpperCase().slice(0, 3) })
            }
            placeholder="YUL"
            maxLength={3}
            className={`${inputCls} uppercase tracking-widest`}
          />
        </Field>

        <Field label="Email (for alerts)">
          <input
            type="email"
            value={profile.email}
            onChange={(e) => onChange({ email: e.target.value })}
            placeholder="you@example.com"
            className={inputCls}
          />
        </Field>

        {/* Phone with country-code picker */}
        <Field label="Phone (for SMS alerts)">
          <div className="flex gap-2">
            <select
              value={dial}
              onChange={(e) => setDial(e.target.value)}
              className={`${inputCls} min-w-[110px] flex-shrink-0 pr-2 cursor-pointer`}
              aria-label="Country code"
            >
              {PHONE_COUNTRIES.map((c) => (
                <option key={c.code} value={c.dial}>
                  {c.flag} {c.dial}
                </option>
              ))}
            </select>
            <input
              type="tel"
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              placeholder="514 555 1234"
              className={`${inputCls} flex-1`}
            />
          </div>
          <span className="text-[10px] text-on-surface-variant/60 mt-1">
            {country.flag} {country.name}
          </span>
        </Field>
      </div>
    </section>
  );
}

const inputCls =
  "w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
        {label}
      </span>
      {children}
    </label>
  );
}
