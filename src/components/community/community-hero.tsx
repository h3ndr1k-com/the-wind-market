"use client";

type SectionTab = "feed" | "reviews" | "riders";

interface CommunityHeroProps {
  activeTab: SectionTab;
  onTabChange: (tab: SectionTab) => void;
}

const TABS: { id: SectionTab; label: string; icon: string }[] = [
  { id: "feed", label: "Feed", icon: "dynamic_feed" },
  { id: "reviews", label: "Reviews", icon: "rate_review" },
  { id: "riders", label: "Riders", icon: "groups" },
];

export function CommunityHero({ activeTab, onTabChange }: CommunityHeroProps) {
  return (
    <section className="px-4 sm:px-6 md:px-12 mb-6 sm:mb-8">
      <div className="mb-5 sm:mb-6">
        <h2 className="text-[10px] sm:text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
          Connect & Share
        </h2>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-headline font-bold tracking-tight text-glow">
          Community
        </h1>
        <p className="text-sm text-on-surface-variant mt-2 max-w-md">
          Real reviews from real riders. Find your next spot, share your sessions,
          and connect with riders worldwide.
        </p>
      </div>

      {/* Section tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`flex items-center gap-2 px-4 min-h-[40px] rounded-full text-xs font-medium whitespace-nowrap transition-all active:scale-95 ${
              activeTab === tab.id
                ? "bg-primary text-on-primary"
                : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>
    </section>
  );
}
