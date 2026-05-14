"use client";

const AVATAR_COLORS = [
  "bg-primary-container",
  "bg-tertiary-container",
  "bg-secondary-container",
  "bg-error-container",
];

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

interface UserAvatarProps {
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
  url?: string;
  // "auto" hashes the name to one of 4 container colors so a community feed
  // shows visually distinct authors. "brand" forces the deep Apple blue —
  // use it for the signed-in user's own avatar so their identity is stable.
  tone?: "auto" | "brand";
}

export function UserAvatar({ name, size = "md", url, tone = "auto" }: UserAvatarProps) {
  const bgColor =
    tone === "brand"
      ? "bg-primary-container"
      : AVATAR_COLORS[hashString(name) % AVATAR_COLORS.length];
  const initials = getInitials(name);

  const sizeClasses = {
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-12 h-12 text-base",
    xl: "w-20 h-20 text-xl",
  };

  if (url) {
    // Avatar URLs come from arbitrary hosts (Supabase storage, Gravatar,
    // OAuth providers). Adding every possible host to next.config.ts
    // remotePatterns is fragile; next/image with unoptimized defeats the
    // optimization. For 40px-ish avatars the optimization gain is negligible
    // — a plain <img> is the right call here.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name}
        className={`${sizeClasses[size]} rounded-full object-cover shrink-0 border border-outline-variant/20`}
      />
    );
  }

  return (
    <div
      className={`${sizeClasses[size]} ${bgColor} rounded-full flex items-center justify-center font-bold text-on-surface shrink-0`}
    >
      {initials}
    </div>
  );
}
