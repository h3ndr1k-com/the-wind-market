import Link from "next/link";

export function Footer() {
  return (
    <footer className="bg-surface-container-high/40 backdrop-blur-md w-full py-8 border-t border-outline-variant/30">
      <div className="flex flex-col md:flex-row justify-between items-center px-8 gap-4">
        <div className="text-xs tracking-wide text-on-surface-variant">
          &copy; {new Date().getFullYear()} The Wind Market
        </div>
        <div className="flex gap-8">
          <Link
            href="#"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Privacy
          </Link>
          <Link
            href="#"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Terms
          </Link>
          <Link
            href="#"
            className="text-xs tracking-wide text-on-surface-variant/70 hover:text-on-surface transition-colors"
          >
            Safety
          </Link>
          <Link
            href="#"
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
