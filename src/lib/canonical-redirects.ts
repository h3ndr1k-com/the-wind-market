// Permanent document redirects for misspelled spot slugs and renamed auth
// entry points. Consumed by next.config.ts so crawlers get 301s, not 200-on-
// the-typo / 404-on-the-correct-spelling.
export const DOCUMENT_REDIRECTS: Array<{
  source: string;
  destination: string;
  permanent: boolean;
}> = [
  { source: "/signup", destination: "/welcome", permanent: true },
  { source: "/spots/eliat", destination: "/spots/eilat", permanent: true },
  { source: "/spots/mikonos", destination: "/spots/mykonos", permanent: true },
  { source: "/spots/grado-pinieta", destination: "/spots/grado-pineta", permanent: true },
  { source: "/spots/apani-punta-pene", destination: "/spots/punta-penne", permanent: true },
];
