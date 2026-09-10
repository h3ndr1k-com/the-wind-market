import { TRENDING_CARD_SKELETON_CLASS } from "@/components/home/trending-card-layout";

// SSR-only seed for the Trending row. Loading shell only — no climatology
// stars/kts — so first paint never contradicts live worldwide ranking from
// /api/trending after HomeClient hydrates.
export function TrendingSeedRow() {
  return (
    <section className="mb-24">
      <div className="px-6 md:px-12 flex justify-between items-end mb-8">
        <div>
          <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
            Live Worldwide Wind
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            The windiest spots right now
          </p>
        </div>
        <div className="flex gap-2">
          <div className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center">
            <span className="material-symbols-outlined">chevron_left</span>
          </div>
          <div className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center">
            <span className="material-symbols-outlined">chevron_right</span>
          </div>
        </div>
      </div>

      <div className="flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 min-h-[308px]">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div
            key={i}
            className={`${TRENDING_CARD_SKELETON_CLASS} bg-surface-container/40 rounded-2xl animate-pulse`}
          />
        ))}
      </div>
    </section>
  );
}
