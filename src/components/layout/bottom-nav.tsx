"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/deals", label: "Explore", icon: "explore" },
  { href: "/favorites", label: "Favorites", icon: "favorite" },
  { href: "/community", label: "Community", icon: "groups" },
  { href: "/profile", label: "Profile", icon: "person" },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="md:hidden fixed bottom-0 left-0 w-full z-50 bg-surface-dim/90 backdrop-blur-2xl flex justify-around items-center px-2 pt-2 pb-safe rounded-t-3xl shadow-[0_-8px_30px_rgba(0,0,0,0.08)] border-t border-outline-variant/20">
      {tabs.map((tab) => {
        const isActive = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`flex flex-col items-center justify-center min-w-[56px] min-h-[56px] px-2 py-1.5 rounded-xl transition-colors active:bg-primary/15 ${
              isActive
                ? "bg-primary/10 text-primary"
                : "text-on-surface-variant hover:text-primary/80"
            }`}
          >
            <span
              className="material-symbols-outlined"
              style={
                isActive
                  ? { fontVariationSettings: "'FILL' 1" }
                  : undefined
              }
            >
              {tab.icon}
            </span>
            <span className="text-[10px] font-medium mt-1">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
