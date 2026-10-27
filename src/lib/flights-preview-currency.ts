import { resolveDealsCurrency } from "@/hooks/useDealsCurrency";
import type { UserProfile } from "@/types";

/** ISO 4217 when valid, else null. */
function normalizeCurrency(code: string | null | undefined): string | null {
  const c = (code ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : null;
}

/**
 * Currency for /flights preview fetches and Skyscanner links.
 * Aligns with /deals: trip origin beats profile home (YUL → CAD even when home is JFK).
 */
export function resolveFlightsPreviewCurrency(input: {
  origin: string;
  urlCurrency: string | null;
  quotedCurrency: string | null;
  profile: Pick<UserProfile, "preferences" | "homeAirport" | "homeBase">;
}): string {
  const fromUrl = normalizeCurrency(input.urlCurrency);
  if (fromUrl) return fromUrl;

  const fromQuoted = normalizeCurrency(input.quotedCurrency);
  if (fromQuoted) return fromQuoted;

  return resolveDealsCurrency(input.origin, null, input.profile).currency;
}
