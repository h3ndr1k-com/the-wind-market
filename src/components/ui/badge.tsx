"use client";

type BadgeVariant =
  | "beginner"
  | "intermediate"
  | "advanced"
  | "flat"
  | "wave"
  | "chop"
  | "airport"
  | "best-value"
  | "great-value"
  | "good-value"
  | "premium"
  | "default";

const VARIANT_STYLES: Record<BadgeVariant, string> = {
  beginner: "bg-emerald-100 text-emerald-700",
  intermediate: "bg-sky-100 text-sky-700",
  advanced: "bg-red-100 text-red-700",
  flat: "bg-teal-100 text-teal-700",
  wave: "bg-blue-100 text-blue-700",
  chop: "bg-amber-100 text-amber-700",
  airport: "bg-violet-100 text-violet-700",
  "best-value": "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300",
  "great-value": "bg-kite-100 text-kite-700 ring-1 ring-kite-300",
  "good-value": "bg-sky-100 text-sky-700",
  "premium": "bg-amber-100 text-amber-700",
  default: "bg-slate-100 text-slate-700",
};

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  className?: string;
}

export function Badge({ label, variant = "default", className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${VARIANT_STYLES[variant]} ${className}`}
    >
      {label}
    </span>
  );
}
