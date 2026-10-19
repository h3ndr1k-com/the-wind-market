// Airport IATA → ISO 4217 currency code, used to auto-detect a sensible
// currency default for the user (Montreal/YUL → CAD, etc.) when they haven't
// explicitly chosen one in Profile > Preferences.
//
// Coverage strategy: top global hubs + every kite-destination's likely
// origin airport. The long tail falls back to airports.ts (synthesized
// entries from KITE_SPOTS), then to FALLBACK_CURRENCY ("EUR").
//
// HOW TO EXTEND: drop new IATA codes into the appropriate currency block
// for high-confidence overrides. Niche kite-destination airports added to
// spots-data.ts will get their currency derived automatically via the
// fallback chain — no manual entry required here.

import { getAirportByIata } from "@/lib/airports";

const BY_CURRENCY: Record<string, string[]> = {
  USD: ["JFK", "LGA", "EWR", "LAX", "SFO", "SEA", "ORD", "MDW", "ATL", "DFW", "IAH", "MIA", "FLL", "MCO", "BOS", "PHL", "DCA", "IAD", "BWI", "DEN", "PHX", "LAS", "SAN", "DTW", "MSP", "STL", "AUS", "TPA", "PDX", "HNL", "OGG", "KOA", "SJC", "OAK", "RDU", "BNA", "PIT", "CLT", "MSY"],
  CAD: ["YUL", "YYZ", "YVR", "YYC", "YOW", "YEG", "YHZ", "YWG"],
  EUR: ["CDG", "ORY", "AMS", "FRA", "MUC", "BER", "DUS", "HAM", "MAD", "BCN", "AGP", "VLC", "BIO", "SVQ", "FCO", "MXP", "LIN", "VCE", "BLQ", "NAP", "BRU", "ATH", "HER", "RHO", "CFU", "MJT", "DUB", "ORK", "HEL", "LIS", "OPO", "FAO", "TFS", "LPA", "ACE", "FUE", "VIE", "WAW", "KRK", "PRG", "BUD", "TLL", "RIX", "VNO", "LJU", "ZAG", "SOF", "OTP", "MLA", "LCA", "PFO"],
  GBP: ["LHR", "LGW", "STN", "LTN", "LCY", "MAN", "BHX", "EDI", "GLA", "BRS"],
  CHF: ["ZRH", "GVA", "BSL"],
  SEK: ["ARN", "GOT", "MMX"],
  NOK: ["OSL", "BGO", "TRD", "SVG"],
  DKK: ["CPH", "AAL", "BLL"],
  ISK: ["KEF", "RKV"],
  CZK: ["PRG"],
  HUF: ["BUD"],
  PLN: ["WAW", "KRK", "GDN", "WRO"],
  RON: ["OTP", "CLJ"],
  BGN: ["SOF", "VAR", "BOJ"],
  HRK: ["ZAG", "SPU", "DBV"],
  TRY: ["IST", "SAW", "AYT", "ESB", "ADB"],
  RUB: ["SVO", "DME", "VKO", "LED"],
  BRL: ["GRU", "GIG", "BSB", "CNF", "FOR", "REC", "SSA", "POA", "CWB"],
  MXN: ["MEX", "CUN", "GDL", "MTY", "PVR", "SJD", "TLC"],
  ARS: ["EZE", "AEP", "COR", "MDZ"],
  CLP: ["SCL", "IPC"],
  COP: ["BOG", "MDE", "CTG", "BAQ", "ADZ"],
  PEN: ["LIM", "CUZ", "AQP"],
  UYU: ["MVD", "PDP"],
  CNY: ["PEK", "PKX", "PVG", "SHA", "CAN", "SZX", "CTU", "CKG", "XIY", "KMG", "HGH"],
  HKD: ["HKG"],
  TWD: ["TPE", "TSA", "KHH"],
  KRW: ["ICN", "GMP", "PUS", "CJU"],
  JPY: ["HND", "NRT", "KIX", "ITM", "NGO", "FUK", "OKA", "CTS"],
  SGD: ["SIN"],
  THB: ["BKK", "DMK", "HKT", "CNX", "USM", "KBV"],
  IDR: ["DPS", "CGK", "SUB", "LOP"],
  MYR: ["KUL", "BKI", "PEN", "LGK"],
  PHP: ["MNL", "CEB", "DVO", "MPH"],
  VND: ["SGN", "HAN", "DAD", "CXR"],
  INR: ["DEL", "BOM", "BLR", "MAA", "CCU", "HYD", "GOI"],
  ILS: ["TLV", "ETM"],
  AED: ["DXB", "AUH", "SHJ"],
  SAR: ["RUH", "JED", "DMM"],
  QAR: ["DOH"],
  KWD: ["KWI"],
  OMR: ["MCT"],
  AUD: ["SYD", "MEL", "BNE", "PER", "ADL", "OOL", "CNS", "HBA", "CBR", "DRW"],
  NZD: ["AKL", "WLG", "CHC", "ZQN", "NSN"],
  ZAR: ["JNB", "CPT", "DUR", "PLZ"],
  EGP: ["CAI", "HRG", "RMF", "SSH", "LXR"],
  MAD: ["CMN", "RAK", "TNG", "AGA", "ESU"],
  KES: ["NBO", "MBA"],
  TND: ["TUN", "DJE"],
  DOP: ["PUJ", "STI", "SDQ", "POP"],
  CVE: ["SID", "RAI", "VXE", "BVC"],
  MUR: ["MRU"],
  XCD: ["SXM", "ANU", "BGI"], // East Caribbean dollar; SXM is technically ANG/USD but XCD is widely used regionally
  XPF: ["NOU", "PPT"],
  BBD: ["BGI"],
};

const AIRPORT_TO_CURRENCY: Record<string, string> = {};
for (const [currency, codes] of Object.entries(BY_CURRENCY)) {
  for (const code of codes) {
    // First write wins — kept stable so duplicate IATAs across blocks (e.g.
    // BGI appearing under XCD and BBD) resolve to the first listed currency.
    if (!AIRPORT_TO_CURRENCY[code]) {
      AIRPORT_TO_CURRENCY[code] = currency;
    }
  }
}

export const FALLBACK_CURRENCY = "EUR";

// Lookup. Returns FALLBACK_CURRENCY for unknown airports so callers can stay
// branchless. The IATA arg is normalized to upper-case.
//
// Resolution order:
//   1. The hand-curated BY_CURRENCY map above (high-confidence, manually
//      verified for major hubs).
//   2. The Airport entry in airports.ts (which includes synthesized entries
//      for kite-destination airports derived from KITE_SPOTS' country).
//   3. FALLBACK_CURRENCY ("EUR").
//
// Step 2 is what gives MZG (Magong, Taiwan) → TWD without anyone manually
// adding TWD here — the spots-data lists Taiwan, the synthesized entry
// derives TWD from the country, and we read it back here.
/**
 * Resolve a known currency for an IATA, or `null` when the airport is
 * unknown. Prefer this over `currencyForAirport` when callers need to
 * distinguish "BER → EUR" from "ZZZ → fell back to EUR".
 */
export function currencyForAirportOrNull(
  iata: string | null | undefined,
): string | null {
  if (!iata) return null;
  const upper = iata.toUpperCase();
  const curated = AIRPORT_TO_CURRENCY[upper];
  if (curated) return curated;
  return getAirportByIata(upper)?.currency ?? null;
}

export function currencyForAirport(iata: string | null | undefined): string {
  return currencyForAirportOrNull(iata) ?? FALLBACK_CURRENCY;
}
