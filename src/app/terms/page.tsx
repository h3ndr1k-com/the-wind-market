import type { Metadata } from "next";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

export const metadata: Metadata = {
  title: "Terms",
  description: "Terms of use for The Wind Market beta.",
  robots: { index: false, follow: true },
};

export default function TermsPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-3xl mx-auto px-6 pt-28 pb-16 text-on-surface">
        <h1 className="text-3xl font-display tracking-tight mb-2">Terms</h1>
        <p className="text-xs text-on-surface-variant mb-8">
          Beta placeholder · Last updated 9 May 2026
        </p>

        <div className="space-y-6 text-sm leading-relaxed text-on-surface-variant">
          <p>
            By using The Wind Market beta you agree that the service is
            provided as-is, with no warranty. Wind forecasts, flight prices,
            and spot information are provided for planning purposes only and
            may be inaccurate or out of date.
          </p>
          <p>
            We are not a travel agent. When you book a flight or activity,
            you contract directly with the airline, operator, or third-party
            booking provider. We are not party to that transaction and are
            not liable for cancellations, refunds, or trip outcomes.
          </p>
          <p>
            Don&apos;t scrape, abuse, or attempt to break the service. Don&apos;t
            use the site to do anything illegal in your jurisdiction. We may
            suspend access at any time during the beta without notice.
          </p>
          <p>
            All content on the site (other than user-submitted content) is
            owned by The Wind Market or our data providers. Spot photos and
            wind data remain the property of their respective sources.
          </p>
          <p className="text-xs italic">
            This is a beta-stage placeholder, not complete terms of service.
            Full terms will be published before public launch.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
