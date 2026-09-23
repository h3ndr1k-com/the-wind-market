import {
  TrendingCard,
  TrendingSpotsHeader,
} from "@/components/home/trending-spots";
import { TRENDING_ROW_MIN_HEIGHT_CLASS } from "@/components/home/trending-card-layout";
import { getHomepageTrendingCards } from "@/lib/trending-window";

// SSR seed for the Trending row — real climatology cards from the bundled
// snapshot so first HTML paint already shows spots (no spinner / empty row).
// HomeClient replaces this with the interactive client row on hydrate; both
// read the same getHomepageTrendingCards() source so markup matches.
export function TrendingSeedRow() {
  const cards = getHomepageTrendingCards();

  return (
    <section className="mb-24" data-trending-source="historical">
      <TrendingSpotsHeader />
      <div
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {cards.map((card, i) => (
          <TrendingCard key={card.destinationId} card={card} index={i} origin="" />
        ))}
      </div>
    </section>
  );
}
