"use client";

function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-surface-container-high ${className}`}
    />
  );
}

export function HeroCardSkeleton() {
  return (
    <div className="rounded-2xl bg-surface-bright/10 backdrop-blur-md p-6 space-y-3">
      <Skeleton className="h-4 w-16 !bg-white/20" />
      <Skeleton className="h-6 w-32 !bg-white/20" />
      <Skeleton className="h-10 w-20 !bg-white/20" />
      <Skeleton className="h-8 w-full !bg-white/20" />
    </div>
  );
}

export function SpotCardSkeleton() {
  return (
    <div className="rounded-xl border border-outline bg-surface-bright p-5 space-y-3">
      <Skeleton className="h-5 w-36" />
      <Skeleton className="h-4 w-24" />
      <div className="flex gap-3 items-end">
        <Skeleton className="h-10 w-16" />
        <Skeleton className="h-8 w-8 rounded-full" />
      </div>
      <Skeleton className="h-12 w-full" />
      <div className="flex gap-2">
        <Skeleton className="h-5 w-14 rounded-full" />
        <Skeleton className="h-5 w-14 rounded-full" />
      </div>
    </div>
  );
}
