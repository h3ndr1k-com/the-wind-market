"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUnreadCount } from "@/hooks/useUnreadCount";

const tabs = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/deals", label: "Explore", icon: "explore" },
  { href: "/favorites", label: "Favorites", icon: "favorite" },
  { href: "/community", label: "Community", icon: "groups" },
  { href: "/messages", label: "Chat", icon: "forum" },
  { href: "/profile", label: "Profile", icon: "person" },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const unread = useUnreadCount();

  return (
    <nav className="md:hidden fixed bottom-0 left-0 w-full z-50 bg-surface-dim/90 backdrop-blur-2xl flex justify-around items-center px-2 pt-2 pb-safe rounded-t-3xl shadow-[0_-8px_30px_rgba(0,0,0,0.08)] border-t border-outline-variant/20">
      {tabs.map((tab) => {
        // /messages has dynamic thread children that should keep the tab lit.
        const isActive =
          tab.href === "/messages"
            ? pathname === tab.href || pathname.startsWith(tab.href + "/")
            : pathname === tab.href;
        const showUnread = tab.href === "/messages" && unread > 0;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={false}
            className={`flex flex-col items-center justify-center min-w-[52px] min-h-[56px] px-1.5 py-1.5 rounded-xl transition-colors active:bg-primary/15 ${
              isActive
                ? "bg-primary/10 text-primary"
                : "text-on-surface-variant hover:text-primary/80"
            }`}
          >
            {/* Icon-font spans can't be hidden/badged directly — wrap them. */}
            <span className="relative">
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
              {showUnread && (
                <span className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-primary ring-2 ring-surface-dim" />
              )}
            </span>
            <span className="text-[10px] font-medium mt-1">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
