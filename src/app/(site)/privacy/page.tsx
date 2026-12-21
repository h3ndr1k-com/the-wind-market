import type { Metadata } from "next";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How The Wind Market handles your data during the beta.",
  robots: { index: false, follow: true },
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-3xl mx-auto px-6 pt-28 pb-16 text-on-surface">
        <h1 className="text-3xl font-display tracking-tight mb-2">Privacy</h1>
        <p className="text-xs text-on-surface-variant mb-8">
          Beta placeholder · Last updated 27 Aug 2026
        </p>

        <div className="space-y-6 text-sm leading-relaxed text-on-surface-variant">
          <p>
            The Wind Market is in private beta. We collect the minimum needed to
            run the product: an email if you set up alerts or a profile, basic
            analytics on which pages you visit, and the search inputs you type
            (dates, destinations) so we can show wind forecasts and flight
            prices.
          </p>
          <p>
            We do not sell your data. Wind forecasts come from Open-Meteo and
            flight prices from third-party airline aggregators — when you click
            through to book, you leave our site and their privacy policy
            applies.
          </p>
          <p>
            We use Vercel Analytics and Speed Insights for aggregate traffic
            and performance metrics. When Google Analytics is configured for
            this deployment, pages also load Google&apos;s gtag library.
          </p>
          <p>
            Some public blog pages may load a third-party tracker, Travelpayouts
            Drive. It starts tracking as soon as it runs, reads the current
            page URL and hash, and has no opt-out of its own. We only load
            it on eligible public blog pages and only after you explicitly opt
            in (Allow). You can decline or withdraw it; withdrawal stops
            future loads.
          </p>
          <p>
            You can request deletion of any data tied to your email at any
            time — write to us via the{" "}
            <a href="/support" className="text-primary hover:underline">
              support page
            </a>
            .
          </p>
          <p className="text-xs italic">
            This is a beta-stage placeholder, not a complete privacy policy. A
            full policy will be published before public launch.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
