import {
  TrendingCard,
  TrendingSpotsHeader,
} from "@/components/home/trending-spots";
import { TRENDING_ROW_MIN_HEIGHT_CLASS } from "@/components/home/trending-card-layout";
import type { TrendingLiveCard } from "@/lib/trending-rank";

// SSR seed for the Trending row — persisted 3-day rideable cards so first
// HTML paint already shows spots (no Open-Meteo wait). HomeClient replaces
// this with the interactive client row on hydrate.
export function TrendingSeedRow({ cards }: { cards: TrendingLiveCard[] }) {
  return (
    <section className="mb-24" data-trending-source="live">
      <TrendingSpotsHeader />
      <div
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {cards.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            Trending spots update every 3 days from live wind.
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
