"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/explore", label: "Explore", icon: "explore" },
  { href: "/sessions", label: "Sessions", icon: "sailing" },
  { href: "/profile", label: "Profile", icon: "person" },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="md:hidden fixed bottom-0 left-0 w-full z-50 bg-surface-dim/90 backdrop-blur-2xl flex justify-around items-center px-6 pb-8 pt-4 rounded-t-3xl shadow-[0_-8px_30px_rgb(0,0,0,0.12)] border-t border-on-surface/10">
      {tabs.map((tab) => {
        const isActive = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`flex flex-col items-center justify-center p-3 rounded-xl transition-colors ${
              isActive
                ? "bg-primary/10 text-primary"
                : "text-on-surface-variant/60 hover:text-primary/80"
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
