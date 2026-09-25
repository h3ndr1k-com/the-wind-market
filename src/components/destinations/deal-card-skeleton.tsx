/** Same outer chrome as DestinationCard so the /deals loader and Suspense
 *  shell occupy the card's footprint before live results paint. */
export function DealCardSkeleton() {
  return (
    <div
      aria-hidden
      className="bg-surface-container-low rounded-2xl border-2 border-white/35 shadow-lg shadow-black/20 overflow-hidden min-h-[520px] sm:min-h-[320px]"
    >
      <div className="h-1 bg-gradient-to-r from-primary to-tertiary opacity-40" />
      <div className="p-4 sm:p-6 space-y-4 animate-pulse">
        <div className="h-7 w-48 max-w-full rounded bg-surface-container-high" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4">
          <div className="h-28 rounded-xl bg-surface-container-high/60" />
          <div className="h-28 rounded-xl bg-surface-container-high/60" />
          <div className="h-28 rounded-xl bg-surface-container-high/60" />
        </div>
        <div className="h-10 rounded-xl bg-surface-container-high/40" />
      </div>
    </div>
  );
}
