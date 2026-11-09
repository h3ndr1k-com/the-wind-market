import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

export const metadata = {
  title: "Safety",
  description: "Kite, wing, and windsurf safety basics.",
  alternates: { canonical: "/safety" },
};

export default function SafetyPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-3xl mx-auto px-6 pt-28 pb-16 text-on-surface">
        <h1 className="text-3xl font-display tracking-tight mb-2">Safety</h1>
        <p className="text-xs text-on-surface-variant mb-8">
          Beta placeholder · Last updated 9 May 2026
        </p>

        <div className="space-y-6 text-sm leading-relaxed text-on-surface-variant">
          <p>
            The Wind Market helps you plan trips around wind. It does not
            tell you whether conditions are safe to ride. That call is yours,
            and it depends on local knowledge, your skill level, your gear,
            and conditions on the day.
          </p>
          <p>
            Forecasts can be wrong. Wind direction matters as much as wind
            speed — onshore, offshore, side-shore, and gusty conditions
            behave very differently. Always check with a local school, ride
            with someone who knows the spot, and respect launch and right-of-way
            rules.
          </p>
          <p>
            Wear a leash, helmet, and impact vest where appropriate. Know
            your self-rescue. Carry a phone or signaling device on long
            downwinders. If you&apos;re new to a sport or a spot, take a
            lesson before going out alone.
          </p>
          <p>
            We are not responsible for injuries, lost gear, or trip outcomes.
            Ride within your limits.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
