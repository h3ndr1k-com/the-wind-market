import {
  EMPTY_TRENDING,
  TrendingCard,
  TrendingSpotsHeader,
} from "@/components/home/trending-spots";
import { TRENDING_ROW_MIN_HEIGHT_CLASS } from "@/components/home/trending-card-layout";
import type { TrendingLiveCard } from "@/lib/trending-rank";

// SSR seed for the Trending row — same live 10 kt cards the page loaded so
// first HTML already shows the row (no spinner / loading bar).
export function TrendingSeedRow({ cards }: { cards: TrendingLiveCard[] }) {
  return (
    <section className="mb-24" data-trending-source="today">
      <TrendingSpotsHeader />
      <div
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {cards.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            {EMPTY_TRENDING}
          </div>
        ) : (
          cards.map((card, i) => (
            <TrendingCard key={card.destinationId} card={card} index={i} origin="" />
          ))
        )}
      </div>
    </section>
  );
}
