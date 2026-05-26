"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useProfile } from "@/hooks/useProfile";
import { useAuth } from "@/hooks/useAuth";
import {
  useSportMode,
  SportMode,
} from "@/components/providers/sport-mode-provider";
import { SkillLevel, GearItem } from "@/types";
import { brandsForType, modelsForBrand } from "@/lib/gear-catalog";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";

// localStorage keys — keep in sync with consumers that may want to clear them.
export const COMPLETED_KEY = "onboardingCompleted";
const STATE_KEY = "onboardingState";

type Frequency = "weekly" | "monthly" | "few" | "starting";
type StepIndex = 1 | 2 | 3 | 4 | 5;

const TOTAL_STEPS = 5;

interface OnboardingData {
  sport: SportMode | null;
  skillLevel: SkillLevel | null;
  frequency: Frequency | null;
  gear: GearItem[];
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
  gear: [],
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

const CUSTOM_VALUE = "__custom__";

function makeGearItem(): GearItem {
  return {
    id: `onb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "kite",
    brand: "",
    model: "",
    size: "",
    favorite: false,
  };
}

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
  const { user, loading: authLoading } = useAuth();

  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState(false);
  const [step, setStep] = useState<StepIndex>(1);
  const [data, setData] = useState<OnboardingData>(EMPTY_DATA);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Mount: decide whether to render, hydrate any resume state.
  useEffect(() => {
    setMounted(true);
    const completed = localStorage.getItem(COMPLETED_KEY);
    if (completed) return;

    // Don't show onboarding to authenticated users — they have a full profile page.
    if (!authLoading && user) {
      try { localStorage.setItem(COMPLETED_KEY, "true"); } catch {}
      return;
    }

    // Wait for auth check before showing (prevents flash for logged-in users).
    if (authLoading) return;

    const persisted = readPersisted();
    if (persisted) {
      setStep(persisted.step);
      setData(persisted.data);
    }
    setActive(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);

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

        const newItems = finalData.gear.filter((g) => g.size.trim());
        if (newItems.length > 0) {
          const existingIds = new Set(prev.gear.map((g) => g.id));
          const additions = newItems.filter((g) => !existingIds.has(g.id));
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

  // "Skip all" — dismiss the entire onboarding flow immediately.
  const skipAll = useCallback(() => {
    setErrors({});
    finish(data, false);
  }, [data, finish]);

  const submitFinal = useCallback(async () => {
    const email = data.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setErrors({ email: "Enter a valid email address." });
      return;
    }
    setSubmitting(true);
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
          gear: data.gear.filter((g) => g.size.trim()),
        }),
      });
    } catch {}
    setSubmitting(false);
    finish({ ...data, email }, true);
  }, [data, finish]);

  const pickSport = (id: SportMode) => {
    setData((d) => ({ ...d, sport: id }));
  };

  const pickSkill = (id: SkillLevel) => {
    setData((d) => ({ ...d, skillLevel: id }));
  };

  const pickFrequency = (id: Frequency) => {
    setData((d) => ({ ...d, frequency: id }));
  };

  const addGearItem = () => {
    setData((d) => ({ ...d, gear: [...d.gear, makeGearItem()] }));
  };

  const updateGearItem = (id: string, patch: Partial<GearItem>) => {
    setData((d) => ({
      ...d,
      gear: d.gear.map((g) =>
        g.id === id
          ? { ...g, ...patch, ...(patch.brand !== undefined ? { model: "" } : {}) }
          : g
      ),
    }));
  };

  const removeGearItem = (id: string) => {
    setData((d) => ({ ...d, gear: d.gear.filter((g) => g.id !== id) }));
  };

  const setAirport = (iata: string) => {
    setData((d) => ({ ...d, homeAirport: iata }));
  };

  const setEmail = (v: string) => setData((d) => ({ ...d, email: v }));

  const canContinue = useMemo(() => {
    switch (step) {
      case 1:
        return !!data.sport;
      case 2:
        return !!data.skillLevel && !!data.frequency;
      case 3:
        return data.gear.some((g) => g.size.trim().length > 0);
      case 4:
        return IATA_RE.test(data.homeAirport);
      case 5:
        return EMAIL_RE.test(data.email.trim());
      default:
        return false;
    }
  }, [step, data]);

  const handleContinue = () => {
    if (step === 5) {
      submitFinal();
      return;
    }
    goNext();
  };

  // "Skip this step" — advance to the next card without filling it in.
  const handleSkipStep = () => {
    setErrors({});
    if (step === 5) {
      finish(data, false);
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
            onClick={skipAll}
            className="text-sm text-on-surface-variant hover:text-on-surface transition"
            title="Skip setup entirely"
          >
            Skip all ×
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
              gear={data.gear}
              onAdd={addGearItem}
              onUpdate={updateGearItem}
              onRemove={removeGearItem}
            />
          )}
          {step === 4 && (
            <StepAirport
              value={data.homeAirport}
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

          <div className="mt-8 flex flex-col gap-2">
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
            {step < 5 && (
              <button
                type="button"
                onClick={handleSkipStep}
                className="w-full text-xs text-on-surface-variant/60 hover:text-on-surface-variant py-1 transition-colors"
              >
                Skip this step →
              </button>
            )}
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
                  ? "border-primary bg-primary/30 text-on-surface"
                  : "border-primary/30 bg-primary/10 text-on-surface hover:border-primary/60 hover:bg-primary/15"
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
                      ? "border-primary bg-primary/30 text-on-surface"
                      : "border-primary/30 bg-primary/10 text-on-surface hover:border-primary/60 hover:bg-primary/15"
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
            className="w-full px-4 py-3 rounded-xl bg-primary/10 border-2 border-primary/30 text-on-surface focus:outline-none focus:border-primary"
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

const KITE_BRANDS = brandsForType("kite");

function GearRow({
  item,
  onUpdate,
  onRemove,
  showRemove,
}: {
  item: GearItem;
  onUpdate: (id: string, patch: Partial<GearItem>) => void;
  onRemove: (id: string) => void;
  showRemove: boolean;
}) {
  const [customBrand, setCustomBrand] = useState("");
  const [customModel, setCustomModel] = useState("");

  const brandValue = KITE_BRANDS.includes(item.brand) ? item.brand : item.brand ? CUSTOM_VALUE : "";
  const models = modelsForBrand("kite", item.brand);
  const modelValue = models.includes(item.model) ? item.model : item.model ? CUSTOM_VALUE : "";

  const handleBrandChange = (v: string) => {
    if (v === CUSTOM_VALUE) {
      onUpdate(item.id, { brand: customBrand });
    } else {
      setCustomBrand("");
      onUpdate(item.id, { brand: v });
    }
  };

  const handleModelChange = (v: string) => {
    if (v === CUSTOM_VALUE) {
      onUpdate(item.id, { model: customModel });
    } else {
      setCustomModel("");
      onUpdate(item.id, { model: v });
    }
  };

  return (
    <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-on-surface-variant mb-1">Brand</label>
          <select
            value={brandValue}
            onChange={(e) => handleBrandChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-surface-container border border-primary/30 text-on-surface text-sm focus:outline-none focus:border-primary"
          >
            <option value="">— Brand —</option>
            {KITE_BRANDS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
            <option value={CUSTOM_VALUE}>Other…</option>
          </select>
          {brandValue === CUSTOM_VALUE && (
            <input
              type="text"
              value={customBrand}
              onChange={(e) => {
                setCustomBrand(e.target.value);
                onUpdate(item.id, { brand: e.target.value });
              }}
              placeholder="Brand name"
              className="mt-1 w-full px-3 py-2 rounded-lg bg-surface-container border border-primary/30 text-on-surface text-sm placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
            />
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-on-surface-variant mb-1">Model</label>
          <select
            value={modelValue}
            onChange={(e) => handleModelChange(e.target.value)}
            disabled={!item.brand}
            className="w-full px-3 py-2 rounded-lg bg-surface-container border border-primary/30 text-on-surface text-sm focus:outline-none focus:border-primary disabled:opacity-40"
          >
            <option value="">— Model —</option>
            {models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
            {item.brand && <option value={CUSTOM_VALUE}>Other…</option>}
          </select>
          {modelValue === CUSTOM_VALUE && (
            <input
              type="text"
              value={customModel}
              onChange={(e) => {
                setCustomModel(e.target.value);
                onUpdate(item.id, { model: e.target.value });
              }}
              placeholder="Model name"
              className="mt-1 w-full px-3 py-2 rounded-lg bg-surface-container border border-primary/30 text-on-surface text-sm placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
            />
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <label className="block text-xs font-medium text-on-surface-variant mb-1">Size</label>
          <input
            type="text"
            value={item.size}
            onChange={(e) => onUpdate(item.id, { size: e.target.value })}
            placeholder="e.g. 9m"
            className="w-full px-3 py-2 rounded-lg bg-surface-container border border-primary/30 text-on-surface text-sm placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
          />
        </div>
        {showRemove && (
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            aria-label="Remove kite"
            className="mt-5 p-2 rounded-lg text-on-surface-variant hover:text-red-400 transition-colors"
          >
            <span className="material-symbols-outlined text-lg">delete</span>
          </button>
        )}
      </div>
    </div>
  );
}

function StepQuiver({
  gear,
  onAdd,
  onUpdate,
  onRemove,
}: {
  gear: GearItem[];
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<GearItem>) => void;
  onRemove: (id: string) => void;
}) {
  useEffect(() => {
    if (gear.length === 0) onAdd();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const items = gear;

  return (
    <>
      <StepHeader
        title="Your kite quiver"
        subtitle="Add your kites — brand, model, and size."
      />

      <div className="space-y-3 max-h-[280px] overflow-y-auto pr-1">
        {items.length === 0 ? (
          <p className="text-sm text-on-surface-variant/60 text-center py-4">
            No kites added yet.
          </p>
        ) : (
          items.map((item) => (
            <GearRow
              key={item.id}
              item={item}
              onUpdate={onUpdate}
              onRemove={onRemove}
              showRemove={items.length > 1}
            />
          ))
        )}
      </div>

      <button
        type="button"
        onClick={onAdd}
        className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-primary/30 text-sm text-on-surface-variant hover:border-primary/60 hover:text-on-surface transition"
      >
        <span className="material-symbols-outlined text-base">add</span>
        Add kite
      </button>
    </>
  );
}

function StepAirport({
  value,
  onChange,
}: {
  value: string;
  onChange: (iata: string) => void;
}) {
  return (
    <>
      <StepHeader
        title="Home airport"
        subtitle="Type your city or airport name."
      />
      <AirportAutocomplete
        value={value}
        onChange={onChange}
        placeholder="e.g. Amsterdam, Cape Town…"
        autoFocus
        className="w-full px-4 py-3 rounded-xl bg-primary/10 border-2 border-primary/30 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
      />
      <p className="mt-2 text-xs text-on-surface-variant/60 text-center">
        Or type the 3-letter IATA code directly.
      </p>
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
        className="w-full px-4 py-3 rounded-xl bg-primary/10 border-2 border-primary/30 text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary disabled:opacity-60"
      />
      {error ? (
        <p className="mt-2 text-xs text-red-400">{error}</p>
      ) : (
        <p className="mt-2 text-xs text-on-surface-variant/60">
          No password. No spam. Skip all to save your answers locally only.
        </p>
      )}
    </>
  );
}
