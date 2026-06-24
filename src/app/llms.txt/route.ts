import { KITE_SPOTS } from "@/lib/spots-data";
import { buildDestinations } from "@/lib/destinations";
import { SITE_URL } from "@/lib/seo";

// /llms.txt — the llms.txt convention (https://llmstxt.org): a concise,
// link-rich, plain-markdown brief so AI crawlers (ChatGPT, Perplexity, Claude,
// Google AI Overviews) can index what the site is and where to look, without
// parsing client-rendered React. Static — the counts only change on deploy.
export const dynamic = "force-static";

export function GET(): Response {
  const spotCount = KITE_SPOTS.length;
  const destCount = buildDestinations().length;

  const body = `# The Wind Market

> Wind-first kitesurf travel planning — find the destinations with the best wind for your dates and book the flights, all in one place. Think "Expedia meets Windy.com for kitesurfers."

The Wind Market ranks ${spotCount} kitesurf spots across ${destCount} destinations by wind quality (Open-Meteo live forecast + 5-year monthly climatology) and pairs each with real cached flight prices, so riders find the best wind for their money and book the trip.

## Core pages
- [Home](${SITE_URL}/): wind search by travel dates + trending high-wind destinations
- [Deals](${SITE_URL}/deals): destinations ranked by wind-per-dollar with live flight prices
- [Spots](${SITE_URL}/spots): browse all ${spotCount} kitesurf spots with forecasts
- [Destinations](${SITE_URL}/destinations): clustered destination guides
- [Guides](${SITE_URL}/guides): how-to and spot guides
- [Blog](${SITE_URL}/blog): kitesurf travel, gear, and destination articles

## How it works
- Wind data: Open-Meteo (free) — live 14-day forecast plus 5-year monthly climatology (kiteable hours per day).
- A spot is "kiteable" when sustained daytime wind clears a rideable threshold (~15+ knots) for enough hours.
- Flight prices: cached for days; a Skyscanner link is shown only when no live price is available.

## Optional
- [Sitemap](${SITE_URL}/sitemap.xml)
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
