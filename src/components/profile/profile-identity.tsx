"use client";

import { UserProfile } from "@/types";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

export function ProfileIdentity({ profile, onChange }: Props) {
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
        <Field label="Home base (city, country)">
          <input
            value={profile.homeBase}
            onChange={(e) => onChange({ homeBase: e.target.value })}
            placeholder="Amsterdam, NL"
            className={inputCls}
          />
        </Field>
        <Field label="Home airport (IATA)">
          <input
            value={profile.homeAirport}
            onChange={(e) => onChange({ homeAirport: e.target.value.toUpperCase().slice(0, 3) })}
            placeholder="AMS"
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
        <Field label="Phone (for SMS alerts)">
          <input
            type="tel"
            value={profile.phone}
            onChange={(e) => onChange({ phone: e.target.value })}
            placeholder="+31 6 12 34 56 78"
            className={inputCls}
          />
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
