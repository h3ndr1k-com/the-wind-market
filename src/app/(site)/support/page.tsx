import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

export const metadata = {
  title: "Support",
  description: "Get in touch with the team.",
  alternates: { canonical: "/support" },
};

const SUPPORT_FORM_URL = "https://tally.so/r/EkvX7r";

export default function SupportPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-3xl mx-auto px-6 pt-28 pb-16 text-on-surface">
        <h1 className="text-3xl font-display tracking-tight mb-2">Support</h1>
        <p className="text-xs text-on-surface-variant mb-8">
          Beta placeholder · Last updated 9 May 2026
        </p>

        <div className="space-y-6 text-sm leading-relaxed text-on-surface-variant">
          <p>
            Found a bug, got a feature request, or want to flag bad spot data?
            We&apos;d love to hear from you — the beta gets better with every
            note.
          </p>

          <a
            href={SUPPORT_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-5 py-3 text-sm font-medium hover:opacity-90 transition-opacity"
          >
            Open the support form
            <span className="material-symbols-outlined text-base">
              arrow_outward
            </span>
          </a>

          <p>
            Prefer email? Reach us at{" "}
            <a
              href="mailto:hello@thewindmarket.com"
              className="text-primary hover:underline"
            >
              hello@thewindmarket.com
            </a>
            .
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
