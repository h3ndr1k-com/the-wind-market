import {
  TrendingCard,
  TrendingSpotsHeader,
} from "@/components/home/trending-spots";
import { TRENDING_ROW_MIN_HEIGHT_CLASS } from "@/components/home/trending-card-layout";
import type { TrendingLiveCard } from "@/lib/trending-rank";

// SSR seed for the Trending row. HomeClient replaces this with the
// interactive client row on hydrate.
export function TrendingSeedRow({ cards }: { cards: TrendingLiveCard[] }) {
  return (
    <section className="mb-24" data-trending-source="live">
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
