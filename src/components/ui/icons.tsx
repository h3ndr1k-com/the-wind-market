export function KiteIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {/* Leading edge top/outer arc */}
      <path d="M 2 17 C 2 3, 22 3, 22 17" />
      {/* Leading edge inner arc (tube thickness) */}
      <path d="M 2 17 C 4 6, 20 6, 22 17" />
      {/* Trailing edge arc */}
      <path d="M 2 17 C 8 12, 16 12, 22 17" />
      
      {/* Struts */}
      <path d="M 12 8.5 L 12 14.5" />
      <path d="M 7.5 10.5 L 8.5 15" />
      <path d="M 16.5 10.5 L 15.5 15" />
      <path d="M 4 14.5 L 5 16.5" />
      <path d="M 20 14.5 L 19 16.5" />
    </svg>
  );
}

export function WingIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {/* Outer Leading Edge */}
      <path d="M 2 13 Q 7 5, 12 4 Q 17 5, 22 13" />
      {/* Inner Leading Edge */}
      <path d="M 2 13 Q 7 8, 12 7 Q 17 8, 22 13" />
      {/* Trailing Edge scalloped */}
      <path d="M 2 13 C 5 18, 9 20, 12 20 C 15 20, 19 18, 22 13" />
      
      {/* Central Boom/Strut */}
      <path d="M 11 7 L 11 19.5" />
      <path d="M 13 7 L 13 19.5" />
      
      {/* Handles */}
      <path d="M 12 10 L 12 13" strokeWidth="2.5" />
      <path d="M 12 15 L 12 18" strokeWidth="2.5" />
      
      {/* Canopy lines */}
      <path d="M 7 10.5 L 7.5 16" strokeWidth="0.75" />
      <path d="M 17 10.5 L 16.5 16" strokeWidth="0.75" />
    </svg>
  );
}
