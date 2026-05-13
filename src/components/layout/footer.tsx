import Link from "next/link";

const FEEDBACK_FORM_URL = "https://tally.so/r/2E1eze";

export function Footer() {
  return (
    <footer className="bg-surface-container-high/40 backdrop-blur-md w-full py-8 border-t border-outline-variant/30">
      <div className="flex flex-col md:flex-row justify-between items-center px-8 gap-4">
        <div className="flex items-center gap-3 text-xs tracking-wide text-on-surface-variant">
          <span>&copy; {new Date().getFullYear()} The Wind Market</span>
          <span className="rounded-full bg-primary/15 text-primary px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider">
            Beta
          </span>
        </div>
        <div className="flex items-center gap-8">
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
            href="/support"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Support
          </Link>
        </div>
        <div className="flex gap-4">
          <span className="material-symbols-outlined text-on-surface-variant/70 hover:text-primary cursor-pointer text-sm">
            language
          </span>
          <span className="material-symbols-outlined text-on-surface-variant/70 hover:text-primary cursor-pointer text-sm">
            rss_feed
          </span>
        </div>
      </div>
    </footer>
  );
}
