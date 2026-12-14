import Link from "next/link";

const FEEDBACK_FORM_URL = "https://tally.so/r/2E1eze";

export function Footer() {
  return (
    <footer className="relative z-10 bg-surface-container-low w-full pt-8 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] md:pb-8 border-t border-outline-variant/30">
      <div className="flex flex-col md:flex-row justify-between items-center px-6 md:px-8 gap-5 md:gap-4">
        <div className="flex items-center gap-3 text-xs tracking-wide text-on-surface-variant">
          <span>&copy; {new Date().getFullYear()} The Wind Market</span>
          <span className="rounded-full bg-primary/15 text-primary px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider">
            Beta
          </span>
        </div>
        <div className="flex flex-wrap justify-center items-center gap-x-5 gap-y-3 md:gap-8">
          <a
            href={FEEDBACK_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 text-primary hover:bg-primary/25 transition-colors px-3 py-1.5 text-xs font-medium tracking-wide"
          >
            <span className="material-symbols-outlined text-sm">
              chat_bubble
            </span>
            Send feedback
          </a>
          <Link href="/blog" className="md:hidden text-xs tracking-wide text-on-surface-variant hover:text-on-surface">
            Blog
          </Link>
          <Link
            href="/privacy"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Privacy
          </Link>
          <Link
            href="/terms"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Terms
          </Link>
          <Link
            href="/safety"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Safety
          </Link>
          <Link
            href="/photo-credits"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Photo credits
          </Link>
          <Link
            href="/support"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Support
          </Link>
        </div>
        <p className="text-xs text-on-surface-variant/70">
          Wind-first trip planning for riders worldwide
        </p>
      </div>
    </footer>
  );
}
