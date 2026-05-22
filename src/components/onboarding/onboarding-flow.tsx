"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useProfile } from "@/hooks/useProfile";
import {
  useSportMode,
  SportMode,
} from "@/components/providers/sport-mode-provider";
import { SkillLevel, GearItem } from "@/types";

// localStorage keys — keep in sync with consumers that may want to clear them.
const COMPLETED_KEY = "onboardingCompleted";
const STATE_KEY = "onboardingState";

type Frequency = "weekly" | "monthly" | "few" | "starting";
type StepIndex = 1 | 2 | 3 | 4 | 5;

const TOTAL_STEPS = 5;

interface OnboardingData {
  sport: SportMode | null;
  skillLevel: SkillLevel | null;
  frequency: Frequency | null;
  kiteSizes: number[];
  homeAirport: string;
  email: string;
}

interface PersistedState {
  step: StepIndex;
  data: OnboardingData;
}

const EMPTY_DATA: OnboardingData = {
  sport: null,
  skillLevel: null,
  frequency: null,
  kiteSizes: [],
  homeAirport: "",
  email: "",
};

const IATA_RE = /^[A-Z]{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SPORTS: { id: SportMode; label: string; icon: string }[] = [
  { id: "kite", label: "Kite", icon: "kitesurfing" },
  { id: "wing", label: "Wing", icon: "sailing" },
  { id: "windsurf", label: "Windsurf", icon: "waves" },
];

const SKILLS: { id: SkillLevel; label: string }[] = [
  { id: "beginner", label: "Beginner" },
  { id: "intermediate", label: "Intermediate" },
  { id: "advanced", label: "Advanced" },
];

const FREQUENCIES: { id: Frequency; label: string }[] = [
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
  { id: "few", label: "Few times a year" },
  { id: "starting", label: "Just starting" },
];

const KITE_SIZES = [5, 7, 8, 9, 10, 12, 14] as const;

// Pre-checked sizes per skill level — informs the quiver UI on entry.
const DEFAULT_SIZES_BY_SKILL: Record<SkillLevel, number[]> = {
  beginner: [9, 12],
  intermediate: [7, 9, 12],
  advanced: [5, 7, 9, 12],
};

function readPersisted(): PersistedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed.data || !parsed.step) return null;
    return {
      step: (parsed.step as StepIndex) ?? 1,
      data: { ...EMPTY_DATA, ...parsed.data },
    };
  } catch {
    return null;
  }
}

export function OnboardingFlow() {
  const { setProfile } = useProfile();
  const { setSportMode } = useSportMode();

  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState(false);
  const [step, setStep] = useState<StepIndex>(1);
  const [data, setData] = useState<OnboardingData>(EMPTY_DATA);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Mount: decide whether to render, hydrate any resume state.
  useEffect(() => {
    // Intentional SSR-hydration gate — flips render path from null to UI once on client.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const completed = localStorage.getItem(COMPLETED_KEY);
    if (completed) return;
    const persisted = readPersisted();
    if (persisted) {
      setStep(persisted.step);
      setData(persisted.data);
    }
    setActive(true);
  }, []);

  // Persist progress every step/data change while active.
  useEffect(() => {
    if (!active) return;
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({ step, data }));
    } catch {}
  }, [active, step, data]);

  const goNext = useCallback(() => {
    setErrors({});
    setStep((s) => (s < TOTAL_STEPS ? ((s + 1) as StepIndex) : s));
  }, []);

  const goBack = useCallback(() => {
    setErrors({});
    setStep((s) => (s > 1 ? ((s - 1) as StepIndex) : s));
  }, []);

  const finish = useCallback(
    (finalData: OnboardingData, didSubmitEmail: boolean) => {
      // Write the captured fields into the existing Profile shape.
      if (finalData.sport) setSportMode(finalData.sport);
      setProfile((prev) => {
        const next = { ...prev };
        if (finalData.skillLevel) next.skillLevel = finalData.skillLevel;
        if (finalData.homeAirport) {
          next.homeAirport = finalData.homeAirport;
          next.notifications = {
            ...prev.notifications,
            watchAirport:
              prev.notifications.watchAirport || finalData.homeAirport,
          };
        }
        if (finalData.email) next.email = finalData.email;

        // Merge kite sizes into existing gear: keep any non-onboarding kite
        // gear, then add a stub GearItem per newly-selected size that isn't
        // already present.
        if (finalData.kiteSizes.length > 0) {
          const existingKiteSizes = new Set(
            prev.gear
              .filter((g) => g.type === "kite")
              .map((g) => g.size.replace(/m$/i, "")),
          );
          const additions: GearItem[] = finalData.kiteSizes
            .filter((sz) => !existingKiteSizes.has(String(sz)))
            .map((sz) => ({
              id: `onb-kite-${sz}-${Date.now()}`,
              type: "kite" as const,
              brand: "",
              model: "",
              size: `${sz}m`,
              favorite: false,
            }));
          if (additions.length > 0) next.gear = [...prev.gear, ...additions];
        }

        if (didSubmitEmail) {
          next.completedAt = prev.completedAt ?? new Date().toISOString();
        }
        return next;
      });

      try {
        localStorage.setItem(COMPLETED_KEY, "true");
        localStorage.removeItem(STATE_KEY);
      } catch {}
      setActive(false);
    },
    [setProfile, setSportMode],
  );

  const submitFinal = useCallback(async () => {
    const email = data.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setErrors({ email: "Enter a valid email address." });
      return;
    }
    setSubmitting(true);
    // /api/beta-signup may not exist yet — fail open so the user isn't blocked.
    try {
      await fetch("/api/beta-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          sport: data.sport,
          skill_level: data.skillLevel,
          frequency: data.frequency,
          home_airport: data.homeAirport,
          kite_sizes: data.kiteSizes,
        }),
      });
    } catch {}
    setSubmitting(false);
    finish({ ...data, email }, true);
  }, [data, finish]);

  const skipFinal = useCallback(() => finish(data, false), [data, finish]);

  // Step 1: Sport picker auto-advances on select (single-choice). Other steps
  // use an explicit Continue button.
  const pickSport = (id: SportMode) => {
    setData((d) => ({ ...d, sport: id }));
  };

  const pickSkill = (id: SkillLevel) => {
    setData((d) => ({
      ...d,
      skillLevel: id,
      // Auto-seed the quiver from the chosen skill — but only if the user
      // hasn't already touched it (kiteSizes still empty).
      kiteSizes:
        d.kiteSizes.length === 0 ? [...DEFAULT_SIZES_BY_SKILL[id]] : d.kiteSizes,
    }));
  };

  const pickFrequency = (id: Frequency) => {
    setData((d) => ({ ...d, frequency: id }));
  };

  const toggleKiteSize = (sz: number) => {
    setData((d) => ({
      ...d,
      kiteSizes: d.kiteSizes.includes(sz)
        ? d.kiteSizes.filter((s) => s !== sz)
        : [...d.kiteSizes, sz].sort((a, b) => a - b),
    }));
  };

  const setAirport = (raw: string) => {
    const up = raw.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
    setData((d) => ({ ...d, homeAirport: up }));
  };

  const setEmail = (v: string) => setData((d) => ({ ...d, email: v }));

  // Per-step continue guards. Returning false disables the next button and
  // prevents accidental advancement past a required field. Skip always works.
  const canContinue = useMemo(() => {
    switch (step) {
      case 1:
        return !!data.sport;
      case 2:
        return !!data.skillLevel && !!data.frequency;
      case 3:
        return data.kiteSizes.length > 0;
      case 4:
        return IATA_RE.test(data.homeAirport);
      case 5:
        return EMAIL_RE.test(data.email.trim());
      default:
        return false;
    }
  }, [step, data]);

  const handleContinue = () => {
    if (step === 4 && !IATA_RE.test(data.homeAirport)) {
      setErrors({ airport: "IATA codes are 3 letters, e.g. AMS." });
      return;
    }
    if (step === 5) {
      submitFinal();
      return;
    }
    goNext();
  };

  const handleSkip = () => {
    setErrors({});
    if (step === 5) {
      skipFinal();
      return;
    }
    goNext();
  };

  if (!mounted || !active) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4 py-8"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to The Wind Market"
    >
      <div className="w-full max-w-md bg-surface-container rounded-2xl border-2 border-white/20 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5">
          {step > 1 ? (
            <button
              type="button"
              onClick={goBack}
              className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-on-surface transition"
              aria-label="Back"
            >
              <span className="material-symbols-outlined text-base">
                arrow_back
              </span>
              <span>Back</span>
            </button>
          ) : (
            <span aria-hidden="true" />
          )}
          <button
            type="button"
            onClick={handleSkip}
            className="text-sm text-on-surface-variant hover:text-on-surface transition"
          >
            Skip
          </button>
        </div>

        <div className="flex justify-center gap-1.5 pt-4">
          {Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((dot) => (
            <span
              key={dot}
              className={`h-1.5 rounded-full transition-all ${
                dot === step
                  ? "w-6 bg-primary"
                  : dot < step
                    ? "w-1.5 bg-primary/60"
                    : "w-1.5 bg-outline-variant/40"
              }`}
            />
          ))}
        </div>

        <div className="px-6 pb-6 pt-6 transition-opacity duration-300">
          {step === 1 && (
            <StepSport sport={data.sport} onPick={pickSport} />
          )}
          {step === 2 && (
            <StepSkillFrequency
              skill={data.skillLevel}
              frequency={data.frequency}
              onPickSkill={pickSkill}
              onPickFrequency={pickFrequency}
            />
          )}
          {step === 3 && (
            <StepQuiver
              selected={data.kiteSizes}
              onToggle={toggleKiteSize}
            />
          )}
          {step === 4 && (
            <StepAirport
              value={data.homeAirport}
              error={errors.airport}
              onChange={setAirport}
            />
          )}
          {step === 5 && (
            <StepEmail
              value={data.email}
              error={errors.email}
              submitting={submitting}
              onChange={setEmail}
            />
          )}

          <div className="mt-8">
            <button
              type="button"
              onClick={handleContinue}
              disabled={!canContinue || submitting}
              className="w-full px-6 py-3 rounded-xl bg-primary text-on-primary font-semibold transition hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {step === 5
                ? submitting
                  ? "Saving…"
                  : "Get started"
                : "Continue"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-6 text-center">
      <h2 className="text-2xl font-headline font-black text-on-surface mb-2">
        {title}
      </h2>
      {subtitle ? (
        <p className="text-sm text-on-surface-variant/80">{subtitle}</p>
      ) : null}
    </div>
  );
}

function StepSport({
  sport,
  onPick,
}: {
  sport: SportMode | null;
  onPick: (s: SportMode) => void;
}) {
  return (
    <>
      <StepHeader
        title="What's your sport?"
        subtitle="We'll tune wind ranges and spots to how you ride."
      />
      <div className="grid grid-cols-3 gap-2">
        {SPORTS.map((s) => {
          const active = sport === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onPick(s.id)}
              className={`flex flex-col items-center gap-2 px-3 py-4 rounded-xl border-2 transition ${
                active
                  ? "border-primary bg-primary/15 text-on-surface"
                  : "border-white/20 bg-surface-container-highest/40 text-on-surface-variant hover:border-outline-variant"
              }`}
            >
              <span className="material-symbols-outlined text-3xl">
                {s.icon}
              </span>
              <span className="text-sm font-medium">{s.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function StepSkillFrequency({
  skill,
  frequency,
  onPickSkill,
  onPickFrequency,
}: {
  skill: SkillLevel | null;
  frequency: Frequency | null;
  onPickSkill: (s: SkillLevel) => void;
  onPickFrequency: (f: Frequency) => void;
}) {
  return (
    <>
      <StepHeader
        title="How experienced are you?"
        subtitle="So we can flag spots that fit your level."
      />
      <div className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-on-surface mb-2">
            Skill level
          </label>
          <div className="grid grid-cols-3 gap-2">
            {SKILLS.map((s) => {
              const active = skill === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onPickSkill(s.id)}
                  className={`px-3 py-2.5 rounded-xl border-2 text-sm font-medium transition ${
                    active
                      ? "border-primary bg-primary/15 text-on-surface"
                      : "border-white/20 bg-surface-container-highest/40 text-on-surface-variant hover:border-outline-variant"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <label
            htmlFor="onb-frequency"
            className="block text-sm font-medium text-on-surface mb-2"
          >
            How often do you ride?
          </label>
          <select
            id="onb-frequency"
            value={frequency ?? ""}
            onChange={(e) => onPickFrequency(e.target.value as Frequency)}
            className="w-full px-4 py-3 rounded-xl bg-surface-container-highest/40 border-2 border-white/20 text-on-surface focus:outline-none focus:border-primary"
          >
            <option value="" disabled>
              Pick one
            </option>
            {FREQUENCIES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

function StepQuiver({
  selected,
  onToggle,
}: {
  selected: number[];
  onToggle: (sz: number) => void;
}) {
  return (
    <>
      <StepHeader
        title="Your kite quiver"
        subtitle="Pick the sizes you own. We pre-checked a typical set — edit it."
      />
      <div className="flex flex-wrap justify-center gap-2">
        {KITE_SIZES.map((sz) => {
          const active = selected.includes(sz);
          return (
            <button
              key={sz}
              type="button"
              onClick={() => onToggle(sz)}
              className={`px-4 py-2.5 rounded-xl border-2 text-sm font-semibold transition ${
                active
                  ? "border-primary bg-primary/15 text-on-surface"
                  : "border-white/20 bg-surface-container-highest/40 text-on-surface-variant hover:border-outline-variant"
              }`}
            >
              {sz}m
            </button>
          );
        })}
      </div>
    </>
  );
}

function StepAirport({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <StepHeader
        title="Home airport"
        subtitle="The 3-letter IATA code you usually fly out of."
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={3}
        autoComplete="off"
        autoCapitalize="characters"
        placeholder="AMS"
        aria-label="Home airport IATA code"
        className="w-full px-4 py-4 rounded-xl bg-surface-container-highest/40 border-2 border-white/20 text-on-surface text-center text-3xl font-bold tracking-[0.4em] uppercase placeholder:text-on-surface-variant/30 focus:outline-none focus:border-primary"
        style={{ fontFeatureSettings: '"tnum"' }}
      />
      {error ? (
        <p className="mt-2 text-xs text-red-400 text-center">{error}</p>
      ) : (
        <p className="mt-2 text-xs text-on-surface-variant/60 text-center">
          e.g. AMS for Amsterdam, JFK for New York.
        </p>
      )}
    </>
  );
}

function StepEmail({
  value,
  error,
  submitting,
  onChange,
}: {
  value: string;
  error?: string;
  submitting: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <StepHeader
        title="Save your spot in the beta"
        subtitle="We'll only email you about wind/price alerts and beta updates."
      />
      <input
        type="email"
        autoComplete="email"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={submitting}
        placeholder="you@example.com"
        aria-label="Email address"
        className="w-full px-4 py-3 rounded-xl bg-surface-container-highest/40 border-2 border-white/20 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary disabled:opacity-60"
      />
      {error ? (
        <p className="mt-2 text-xs text-red-400">{error}</p>
      ) : (
        <p className="mt-2 text-xs text-on-surface-variant/60">
          No password. No spam. Skip to save your answers locally only.
        </p>
      )}
    </>
  );
}
