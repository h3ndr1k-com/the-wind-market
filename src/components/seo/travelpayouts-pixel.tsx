// Travelpayouts (Aviasales) affiliate verification + tracking pixel, account
// 531465. A RAW <script> tag — NOT next/script, which only emitted a
// <link rel=preload> the Travelpayouts verifier can't detect. Server-rendered
// so it lands in the served HTML the verifier crawls.
//
// Scoped to flight-conversion pages (deals, spot detail, flights) instead of
// the global layout: the pixel does ~13s of main-thread work on throttled
// mobile, which tanked the homepage — a discovery page with no affiliate
// click-out — to a ~49 Lighthouse score. It belongs where the Skyscanner /
// Aviasales CTAs actually are. Must be DEPLOYED to the live domain to verify.
export function TravelpayoutsPixel() {
  return <script async src="https://emrldco.com/NTMxNDY1.js?t=531465" />;
}
