import {
  TrendingCard,
  TrendingSpotsHeader,
} from "@/components/home/trending-spots";
import { TRENDING_ROW_MIN_HEIGHT_CLASS } from "@/components/home/trending-card-layout";
import type { TrendingLiveCard } from "@/lib/trending-rank";

// SSR seed for the Trending row — same cards the page loaded (snapshot spots
// + today's kts) so first HTML already shows the row (no spinner / empty row).
export function TrendingSeedRow({ cards }: { cards: TrendingLiveCard[] }) {
  return (
    <section className="mb-24" data-trending-source="today">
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
