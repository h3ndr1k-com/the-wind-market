// Permanent document redirects for misspelled spot slugs and renamed auth
// entry points. Consumed by next.config.ts so crawlers get 301s, not 200-on-
// the-typo / 404-on-the-correct-spelling.
import { spotAliasRedirects } from "./spot-aliases";
export const DOCUMENT_REDIRECTS: Array<{
  source: string;
  destination: string;
  permanent: boolean;
}> = [
  { source: "/signup", destination: "/welcome", permanent: true },
  // Legacy discovery URL — homepage is the entry; soft page redirect was not
  // a reliable 301 for crawlers (prod still served a 200 shell).
  { source: "/explore", destination: "/", permanent: true },
  { source: "/spots/eliat", destination: "/spots/eilat", permanent: true },
  { source: "/spots/mikonos", destination: "/spots/mykonos", permanent: true },
  { source: "/spots/grado-pinieta", destination: "/spots/grado-pineta", permanent: true },
  { source: "/spots/apani-punta-pene", destination: "/spots/punta-penne", permanent: true },
  { source: "/spots/amwaj-yatch-club", destination: "/spots/amwaj-yacht-club", permanent: true },
  { source: "/spots/mc-donald-s-beach", destination: "/spots/mcdonalds-beach", permanent: true },
  { source: "/spots/colonial-del-sacramento", destination: "/spots/colonia-del-sacramento", permanent: true },
  // ASCII-stripped location slug → unicode-safe Alaçatı. cesme-alacat is
  // Pirlanta (different beach), not a duplicate — leave it.
  { source: "/locations/alacat-cesme", destination: "/locations/alacati", permanent: true },
  // Renamed display hub (Icaraí → Icaraizinho); keep old slug working.
  { source: "/locations/icarai", destination: "/locations/icaraizinho", permanent: true },
  // Renamed spot ids (and, once picked, merged duplicates) → current slug.
  ...spotAliasRedirects(),
];
