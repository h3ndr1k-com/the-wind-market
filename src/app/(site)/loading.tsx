// Instant soft-nav chrome while any route's RSC flight is in flight.
// Keeps logo / Explore / Favorites clicks from feeling dead when the
// destination (especially `/` trending) is still computing.

export default function RootLoading() {
  return (
    <div
      className="min-h-screen bg-[radial-gradient(circle_at_80%_10%,rgba(0,64,221,0.15),transparent_42%),linear-gradient(145deg,#02040a,#071226_55%,#02040a)]"
      aria-busy="true"
      aria-label="Loading"
    >
      <div className="fixed top-0 w-full z-[110] px-4 sm:px-6 py-3 sm:py-4 flex justify-between items-center">
        <div className="h-5 w-36 rounded bg-white/10 animate-pulse" />
        <div className="hidden md:flex gap-8">
          <div className="h-4 w-16 rounded bg-white/10 animate-pulse" />
          <div className="h-4 w-16 rounded bg-white/10 animate-pulse" />
          <div className="h-4 w-20 rounded bg-white/10 animate-pulse" />
        </div>
        <div className="h-10 w-10 rounded-full bg-white/10 animate-pulse" />
      </div>
      <main className="pt-24 px-4 sm:px-6 md:px-12 max-w-[1400px] mx-auto">
        <div className="h-16 sm:h-20 w-3/4 max-w-xl rounded bg-white/10 animate-pulse mb-8" />
        <div className="w-full rounded-2xl border-2 border-white/20 bg-[#0c162a]/60 min-h-[88px] mb-12 animate-pulse" />
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="w-52 h-64 shrink-0 rounded-2xl bg-white/10 animate-pulse"
            />
          ))}
        </div>
      </main>
    </div>
  );
}
