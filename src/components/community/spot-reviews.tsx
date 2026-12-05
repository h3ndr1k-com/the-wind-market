"use client";

import { useRouter } from "next/navigation";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSpotReviews, useCreateReview } from "@/hooks/useReviews";
import { useProfile } from "@/hooks/useProfile";
import { KITE_SPOTS } from "@/lib/spots-data";
import { CompassDirection, WaterCondition } from "@/types";
import { ReviewCard } from "./review-card";
import { StarRating } from "./star-rating";
import { spotPlaceLabel } from "@/lib/spot-label";

type SortOption = "recent" | "highest" | "helpful";

const COMPASS: CompassDirection[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

interface SpotReviewsProps {
  spotId?: string;
  showVisitFeedback?: boolean;
}

export function SpotReviews({
  spotId: fixedSpotId,
  showVisitFeedback = false,
}: SpotReviewsProps) {
  const [pickedSpot, setPickedSpot] = useState<string | null>(fixedSpotId ?? null);
  const activeSpotId = fixedSpotId ?? pickedSpot;
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [composing, setComposing] = useState(false);
  const { user, mounted } = useProfile();
  const router = useRouter();

  const { reviews, loading, error, refetch } = useSpotReviews(activeSpotId);

  // Gate BEFORE the composer opens. Checking auth only at submit let an anon
  // user write a full review, then threw it away on the login redirect.
  function onWriteClick() {
    if (!mounted) return;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setComposing(true);
  }

  const sorted = useMemo(() => {
    const arr = [...reviews];
    switch (sortBy) {
      case "highest":
        arr.sort((a, b) => b.rating - a.rating);
        break;
      case "helpful":
        arr.sort((a, b) => b.helpfulCount - a.helpfulCount);
        break;
      case "recent":
      default:
        arr.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return arr;
  }, [reviews, sortBy]);

  return (
    <section>
      <div className="mb-6">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
          From the Field
        </h2>
        <h3 className="text-xl font-headline font-bold">Spot Reviews</h3>
      </div>

      {!fixedSpotId && (
        <div className="mb-4">
          <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
            Pick a spot
          </label>
          <select
            value={pickedSpot ?? ""}
            onChange={(e) => setPickedSpot(e.target.value || null)}
            className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-primary"
          >
            <option value="">— Select a spot —</option>
            {KITE_SPOTS.slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {spotPlaceLabel(s.name, s.country)}
                </option>
              ))}
          </select>
        </div>
      )}

      {activeSpotId ? (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-6">
            <span className="text-[10px] uppercase tracking-widest text-on-surface-variant/50">
              Sort by
            </span>
            {(
              [
                { id: "recent", label: "Recent" },
                { id: "highest", label: "Top Rated" },
                { id: "helpful", label: "Most Helpful" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setSortBy(opt.id)}
                className={`text-[11px] px-2.5 py-1 rounded-lg transition-all ${
                  sortBy === opt.id
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-on-surface-variant/60 hover:text-on-surface-variant"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {loading && reviews.length === 0 && (
            <div className="text-center py-8 text-on-surface-variant/50 text-sm">Loading reviews...</div>
          )}

          {error && (
            <div className="text-center py-4 text-error text-xs">Error: {error}</div>
          )}

          <div className="flex flex-col gap-4">
            {sorted.map((review) => (
              <ReviewCard key={review.id} review={review} showSpotName={!fixedSpotId} />
            ))}
          </div>

          {!loading && sorted.length === 0 && (
            <div className="text-center py-12 text-on-surface-variant/50 text-sm">
              No reviews yet for this spot. Be the first.
            </div>
          )}

          <div
            className={`mt-6 grid gap-3 ${
              showVisitFeedback ? "grid-cols-1 sm:grid-cols-2 sm:max-w-xl" : "grid-cols-1"
            }`}
          >
            {showVisitFeedback && (
              <a
                href="https://tally.so/r/RGjY84"
                target="_blank"
                rel="noopener noreferrer"
                className="group/feedback min-h-12 px-3 py-2.5 rounded-xl border border-outline-variant/40 bg-surface-container/60 hover:bg-surface-container hover:border-primary/40 transition-all flex items-center justify-center gap-2 text-center"
              >
                <span className="material-symbols-outlined text-primary text-[18px]">rate_review</span>
                <span className="text-sm font-semibold text-on-surface">Been here?</span>
                <span className="material-symbols-outlined text-on-surface-variant group-hover/feedback:text-primary text-[15px]">arrow_outward</span>
              </a>
            )}
            <button
              type="button"
              onClick={onWriteClick}
              className="min-h-12 px-3 py-2.5 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">edit</span>
              Write a review
            </button>
          </div>

          {composing && (
            <ReviewComposer
              spotId={activeSpotId}
              onClose={() => setComposing(false)}
              onSuccess={() => {
                setComposing(false);
                void refetch();
              }}
            />
          )}
        </>
      ) : (
        <div className="text-center py-12 text-on-surface-variant/50 text-sm">
          Pick a spot above to read its reviews.
        </div>
      )}
    </section>
  );
}

interface ReviewComposerProps {
  spotId: string;
  onClose: () => void;
  onSuccess: () => void;
}

function ReviewComposer({ spotId, onClose, onSuccess }: ReviewComposerProps) {
  const { user } = useProfile();
  const router = useRouter();
  const createReview = useCreateReview();

  const [rating, setRating] = useState(5);
  // Local Y/M/D, not toISOString(): UTC conversion defaults users east of
  // Greenwich to yesterday around midnight.
  const [visitDate, setVisitDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [windKts, setWindKts] = useState<string>("");
  const [windDir, setWindDir] = useState<CompassDirection | "">("");
  const [gusty, setGusty] = useState(false);
  const [water, setWater] = useState<WaterCondition | "">("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit() {
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (title.length < 5 || title.length > 100) {
      setError("Title must be 5–100 characters");
      return;
    }
    if (body.length < 20 || body.length > 2000) {
      setError("Review must be 20–2000 characters");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const wind = windKts.trim() ? parseFloat(windKts) : null;
      await createReview({
        spot_id: spotId,
        rating,
        visit_date: visitDate,
        title: title.trim(),
        body: body.trim(),
        avg_wind_kts: Number.isFinite(wind ?? NaN) ? wind : null,
        wind_direction: windDir || null,
        gusty: gusty || null,
        water_condition: water || null,
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "save_failed");
    } finally {
      setSubmitting(false);
    }
  }

  // Portaled to body: rendered inline, the equal-z BottomNav (later DOM
  // sibling) wins the stacking tie and covers the action row on mobile.
  // z-[130] clears the nav (50) and profile banner (120).
  return createPortal(
    <div
      className="fixed inset-0 z-[130] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg bg-surface text-on-surface rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-headline font-bold">Write a review</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-surface-container flex items-center justify-center"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="mb-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
            Rating
          </p>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                className="cursor-pointer"
                aria-label={`${n} stars`}
              >
                <StarRating rating={n <= rating ? 5 : 0} size="md" />
              </button>
            ))}
          </div>
          <div className="text-[11px] text-on-surface-variant/60 mt-1">{rating}/5</div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
              Visit date
            </label>
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
              Avg wind (kts)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              value={windKts}
              onChange={(e) => setWindKts(e.target.value)}
              placeholder="optional"
              className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
              Wind direction
            </label>
            <select
              value={windDir}
              onChange={(e) => setWindDir((e.target.value as CompassDirection) || "")}
              className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
            >
              <option value="">—</option>
              {COMPASS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
              Water
            </label>
            <select
              value={water}
              onChange={(e) => setWater((e.target.value as WaterCondition) || "")}
              className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
            >
              <option value="">—</option>
              <option value="flat">Flat</option>
              <option value="chop">Chop</option>
              <option value="wave">Wave</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 mb-4 text-xs text-on-surface-variant">
          <input
            type="checkbox"
            checked={gusty}
            onChange={(e) => setGusty(e.target.checked)}
            className="rounded"
          />
          Gusty
        </label>

        <div className="mb-3">
          <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
            Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, 100))}
            placeholder="e.g. Levante was firing"
            className="w-full rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
          />
          <div className="text-[10px] text-on-surface-variant/50 text-right mt-1">
            {title.length}/100
          </div>
        </div>

        <div className="mb-4">
          <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
            Review
          </label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value.slice(0, 2000))}
            placeholder="What was the wind like? How were the conditions? Any tips for other riders?"
            className="w-full min-h-[120px] rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm focus:outline-none focus:border-primary"
          />
          <div className="text-[10px] text-on-surface-variant/50 text-right mt-1">
            {body.length}/2000
          </div>
        </div>

        {error && <p className="text-xs text-error mb-3">{error}</p>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-surface-container text-on-surface-variant text-sm font-medium hover:bg-surface-container-high transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={submitting}
            className="flex-1 py-3 rounded-xl bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {submitting ? "Posting..." : "Post review"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
