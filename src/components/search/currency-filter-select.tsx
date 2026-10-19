"use client";

import { CURRENCIES } from "@/lib/currencies";

interface CurrencyFilterSelectProps {
  value: string | null;
  autoLabel: string;
  onChange: (code: string | null) => void;
  className?: string;
}

export function CurrencyFilterSelect({
  value,
  autoLabel,
  onChange,
  className = "",
}: CurrencyFilterSelectProps) {
  const sorted = [...CURRENCIES].sort((a, b) => a.code.localeCompare(b.code));

  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      className={
        className ||
        "bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm font-medium text-on-surface outline-none focus:border-primary w-full"
      }
      aria-label="Display currency"
    >
      <option value="">{autoLabel}</option>
      <option value="" disabled>
        ──────────
      </option>
      {sorted.map((c) => (
        <option key={c.code} value={c.code}>
          {c.code} ({c.symbol})
        </option>
      ))}
    </select>
  );
}
