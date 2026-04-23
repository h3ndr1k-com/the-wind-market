"use client";

import { useMemo, useState } from "react";
import { FavoriteSpot, UserProfile } from "@/types";
import { KITE_SPOTS } from "@/lib/spots-data";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

export function ProfileFavoriteSpots({ profile, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const takenIds = new Set(profile.favoriteSpots.map((s) => s.spotId));
    return KITE_SPOTS.filter(
      (s) =>
        !takenIds.has(s.id) &&
        (s.name.toLowerCase().includes(q) || s.country.toLowerCase().includes(q))
    ).slice(0, 6);
  }, [query, profile.favoriteSpots]);

  const addSpot = (spotId: string) => {
    const entry: FavoriteSpot = {
      spotId,
      rating: 5,
      note: "",
      visitedAt: new Date().toISOString().slice(0, 10),
    };
    onChange({ favoriteSpots: [...profile.favoriteSpots, entry] });
    // Keep the picker open so the user can add multiple spots in a row.
    // Clearing the query resets the search field for the next pick.
    setQuery("");
  };

  const updateSpot = (idx: number, patch: Partial<FavoriteSpot>) => {
    const next = profile.favoriteSpots.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange({ favoriteSpots: next });
  };

  const removeSpot = (idx: number) => {
    onChange({ favoriteSpots: profile.favoriteSpots.filter((_, i) => i !== idx) });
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
            placeholder="Search kite spots…"
            autoFocus
            className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm border border-outline-variant/20 focus:border-primary/50 focus:outline-none"
          />
          {matches.length > 0 && (
            <div className="mt-2 bg-surface-container rounded-xl border border-outline-variant/20 max-h-60 overflow-y-auto">
              {matches.map((spot) => (
                <button
                  key={spot.id}
                  onClick={() => addSpot(spot.id)}
                  className="w-full text-left px-4 py-2.5 hover:bg-surface-container-high text-sm flex justify-between items-center"
                >
                  <span className="font-medium">{spot.name}</span>
                  <span className="text-xs text-on-surface-variant/60">{spot.country}</span>
                </button>
              ))}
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
          {profile.favoriteSpots.map((fav, idx) => {
            const spot = KITE_SPOTS.find((s) => s.id === fav.spotId);
            return (
              <div
                key={`${fav.spotId}-${idx}`}
                className="bg-surface-container rounded-xl p-4 border border-outline-variant/10"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="font-bold text-sm">{spot?.name ?? fav.spotId}</div>
                    <div className="text-xs text-on-surface-variant/60">{spot?.country}</div>
                  </div>
                  <button
                    onClick={() => removeSpot(idx)}
                    className="text-on-surface-variant/50 hover:text-error"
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
                      <span className={n <= fav.rating ? "text-tertiary" : "text-outline-variant/30"}>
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
            );
          })}
        </div>
      )}
    </section>
  );
}
