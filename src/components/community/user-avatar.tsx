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
}

export function UserAvatar({ name, size = "md", url }: UserAvatarProps) {
  const colorIndex = hashString(name) % AVATAR_COLORS.length;
  const bgColor = AVATAR_COLORS[colorIndex];
  const initials = getInitials(name);

  const sizeClasses = {
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-12 h-12 text-base",
    xl: "w-20 h-20 text-xl",
  };

  if (url) {
    return (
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
