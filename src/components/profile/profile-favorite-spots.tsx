"use client";

import { useMemo, useState } from "react";
import { FavoriteSpot, UserProfile } from "@/types";
import { suggestCities, KiteCity } from "@/lib/kite-cities";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ProfileFavoriteSpots({ profile, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);

  // Filter out cities the user has already logged so the picker keeps moving
  // forward — type spot 1, save, type spot 2, save, etc.
  const matches = useMemo<KiteCity[]>(() => {
    const q = query.trim();
    if (!q) return [];
    const taken = new Set(
      profile.favoriteSpots.map(
        (f) => `${f.city.toLowerCase()}|${f.country.toLowerCase()}`
      )
    );
    return suggestCities(q, 12).filter(
      (c) => !taken.has(`${c.city.toLowerCase()}|${c.country.toLowerCase()}`)
    );
  }, [query, profile.favoriteSpots]);

  const addFromMatch = (match: KiteCity) => {
    const entry: FavoriteSpot = {
      city: match.city,
      country: match.country,
      rating: 5,
      note: "",
      visitedAt: today(),
    };
    onChange({ favoriteSpots: [...profile.favoriteSpots, entry] });
    setQuery("");
  };

  // Fallback for cities the curated index doesn't know about. We still add
  // the entry so the user isn't blocked — they can fill in the country inline
  // on the card below. This is the "Podersdorf-style" edge case escape hatch.
  const addCustom = () => {
    const city = query.trim();
    if (!city) return;
    const entry: FavoriteSpot = {
      city,
      country: "",
      rating: 5,
      note: "",
      visitedAt: today(),
    };
    onChange({ favoriteSpots: [...profile.favoriteSpots, entry] });
    setQuery("");
  };

  const updateSpot = (idx: number, patch: Partial<FavoriteSpot>) => {
    const next = profile.favoriteSpots.map((s, i) =>
      i === idx ? { ...s, ...patch } : s
    );
    onChange({ favoriteSpots: next });
  };

  const removeSpot = (idx: number) => {
    onChange({
      favoriteSpots: profile.favoriteSpots.filter((_, i) => i !== idx),
    });
  };

  return (
    <section className="glass-card rounded-2xl p-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold">
          Where You&apos;ve Kited
        </h2>
        <button
          onClick={() => setPicking((p) => !p)}
          className="text-xs text-primary hover:underline flex items-center gap-1"
        >
          <span className="material-symbols-outlined text-[16px]">
            {picking ? "close" : "add"}
          </span>
          {picking ? "Cancel" : "Add spot"}
        </button>
      </div>
      <p className="text-sm text-on-surface-variant/70 mb-5">
        Your history + what made it memorable. Other kiters can see this on your card.
      </p>

      {picking && (
        <div className="mb-5">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (matches.length > 0) addFromMatch(matches[0]);
                else if (query.trim()) addCustom();
              }
            }}
            placeholder="Start typing a city — e.g. Byron Bay"
            autoFocus
            className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm border border-outline-variant/20 focus:border-primary/50 focus:outline-none"
          />
          {query.trim() && (
            <div className="mt-2 bg-surface-container rounded-xl border border-outline-variant/20 max-h-60 overflow-y-auto">
              {matches.map((m) => (
                <button
                  key={`${m.city}|${m.country}`}
                  onClick={() => addFromMatch(m)}
                  className="w-full text-left px-4 py-2.5 hover:bg-surface-container-high text-sm flex justify-between items-center"
                >
                  <span className="font-medium">{m.city}</span>
                  <span className="text-xs text-on-surface-variant/60">
                    {m.country}
                  </span>
                </button>
              ))}
              <button
                onClick={addCustom}
                className="w-full text-left px-4 py-2.5 hover:bg-surface-container-high text-xs text-primary flex items-center gap-1.5 border-t border-outline-variant/10"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                Add &ldquo;{query.trim()}&rdquo; anyway (edit country below)
              </button>
            </div>
          )}
        </div>
      )}

      {profile.favoriteSpots.length === 0 ? (
        <p className="text-sm text-on-surface-variant/50 text-center py-6">
          No spots yet — add a place you&apos;ve kited.
        </p>
      ) : (
        <div className="space-y-3">
          {profile.favoriteSpots.map((fav, idx) => (
            <div
              key={`${fav.city}-${fav.country}-${idx}`}
              className="bg-surface-container rounded-xl p-4 border border-outline-variant/10"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="grid grid-cols-2 gap-2 flex-1 min-w-0">
                  <input
                    value={fav.city}
                    onChange={(e) => updateSpot(idx, { city: e.target.value })}
                    placeholder="City"
                    className="bg-surface rounded-lg px-2 py-1.5 text-sm font-bold border border-outline-variant/20 focus:border-primary/50 focus:outline-none"
                  />
                  <input
                    value={fav.country}
                    onChange={(e) => updateSpot(idx, { country: e.target.value })}
                    placeholder="Country"
                    className="bg-surface rounded-lg px-2 py-1.5 text-xs text-on-surface-variant border border-outline-variant/20 focus:border-primary/50 focus:outline-none"
                  />
                </div>
                <button
                  onClick={() => removeSpot(idx)}
                  className="text-on-surface-variant/50 hover:text-error shrink-0"
                  aria-label="Remove spot"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                </button>
              </div>

              <div className="flex items-center gap-1 mb-3">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => updateSpot(idx, { rating: n })}
                    className="text-[20px] leading-none"
                    aria-label={`${n} stars`}
                  >
                    <span
                      className={
                        n <= fav.rating ? "text-tertiary" : "text-outline-variant/30"
                      }
                    >
                      ★
                    </span>
                  </button>
                ))}
                <input
                  type="date"
                  value={fav.visitedAt}
                  onChange={(e) => updateSpot(idx, { visitedAt: e.target.value })}
                  className="ml-auto bg-surface-container-high rounded-lg px-2 py-1 text-xs border border-outline-variant/20"
                />
              </div>

              <textarea
                value={fav.note}
                onChange={(e) => updateSpot(idx, { note: e.target.value })}
                placeholder="What you loved about it — conditions, crew, the local scene…"
                rows={2}
                className="w-full bg-surface rounded-lg px-3 py-2 text-xs border border-outline-variant/20 focus:border-primary/50 focus:outline-none resize-none"
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
