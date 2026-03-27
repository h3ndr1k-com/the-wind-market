import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

interface TopNavProps {
  activeTab?: "explore" | "destinations" | "community";
}

export function TopNav({ activeTab = "explore" }: TopNavProps) {
  return (
    <nav className="fixed top-0 w-full z-50 bg-surface-dim/40 backdrop-blur-xl flex justify-between items-center px-6 py-4">
      <Link href="/" className="flex items-center gap-2">
        <span className="material-symbols-outlined text-primary">waves</span>
        <span className="text-xl font-black text-primary tracking-wide uppercase font-headline">
          The Wind Market
        </span>
      </Link>

      <div className="hidden md:flex items-center gap-8">
        <Link
          href="/"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "explore"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Explore
        </Link>
        <Link
          href="/"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "destinations"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Destinations
        </Link>
        <Link
          href="/community"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "community"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Community
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <ThemeToggle />
        <button className="p-2 text-on-surface-variant hover:text-primary transition-colors">
          <span className="material-symbols-outlined">search</span>
        </button>
        <button className="p-2 text-on-surface-variant hover:text-primary transition-colors">
          <span className="material-symbols-outlined">account_circle</span>
        </button>
      </div>
    </nav>
  );
}
