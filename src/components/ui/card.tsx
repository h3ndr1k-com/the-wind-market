"use client";

interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  hover?: boolean;
}

export function Card({ children, className = "", onClick, hover = true }: CardProps) {
  return (
    <div
      onClick={onClick}
      className={`rounded-xl border border-outline bg-surface-bright shadow-sm ${
        hover ? "card-hover" : ""
      } ${onClick ? "cursor-pointer" : ""} ${className}`}
    >
      {children}
    </div>
  );
}
