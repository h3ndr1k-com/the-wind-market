"use client";

import { useState, useMemo } from "react";
import { MOCK_REVIEWS } from "@/lib/community-data";
import { KITE_SPOTS } from "@/lib/spots-data";
import { ReviewCard } from "./review-card";

type SortOption = "recent" | "highest" | "helpful";

export function SpotReviews() {
  const [selectedSpot, setSelectedSpot] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortOption>("recent");

  // Get spots that have reviews
  const spotsWithReviews = useMemo(() => {
    const spotIds = [...new Set(MOCK_REVIEWS.map((r) => r.spotId))];
    return spotIds
      .map((id) => KITE_SPOTS.find((s) => s.id === id))
      .filter(Boolean);
  }, []);

  // Filter and sort reviews
  const filteredReviews = useMemo(() => {
    const reviews = selectedSpot
      ? MOCK_REVIEWS.filter((r) => r.spotId === selectedSpot)
      : [...MOCK_REVIEWS];

    switch (sortBy) {
      case "highest":
        reviews.sort((a, b) => b.rating - a.rating);
        break;
      case "helpful":
        reviews.sort((a, b) => b.helpful - a.helpful);
        break;
      case "recent":
      default:
        reviews.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    }

    return reviews;
  }, [selectedSpot, sortBy]);

  return (
    <section>
      <div className="mb-6">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
          From the Field
        </h2>
        <h3 className="text-xl font-headline font-bold">Spot Reviews</h3>
      </div>

      {/* Filter pills */}
      <div className="flex overflow-x-auto gap-2 no-scrollbar mb-4 pb-1">
        <button
          onClick={() => setSelectedSpot(null)}
          className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            selectedSpot === null
              ? "bg-primary text-on-primary"
              : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
          }`}
        >
          All Spots
        </button>
        {spotsWithReviews.map((spot) =>
          spot ? (
            <button
              key={spot.id}
              onClick={() => setSelectedSpot(spot.id)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                selectedSpot === spot.id
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
              }`}
            >
              {spot.name}
            </button>
          ) : null
        )}
      </div>

      {/* Sort */}
      <div className="flex items-center gap-2 mb-6">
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

      {/* Reviews list */}
      <div className="flex flex-col gap-4">
        {filteredReviews.map((review) => (
          <ReviewCard
            key={review.id}
            review={review}
            showSpotName={selectedSpot === null}
          />
        ))}
      </div>

      {filteredReviews.length === 0 && (
        <div className="text-center py-12 text-on-surface-variant/50 text-sm">
          No reviews yet for this spot.
        </div>
      )}

      {/* Write review CTA */}
      <button className="w-full mt-6 py-3 rounded-xl bg-primary text-on-primary font-medium text-sm hover:bg-primary/90 transition-colors flex items-center justify-center gap-2">
        <span className="material-symbols-outlined text-[18px]">edit</span>
        Write a Review
      </button>
    </section>
  );
}
