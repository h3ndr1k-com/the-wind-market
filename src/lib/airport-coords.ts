// Curated destination-airport coordinates for distance audits and
// "via XXX · N km drive" labels. Independent of spot-mean proxies in
// price-estimate.ts — those cannot detect a wrongly assigned nearestAirport
// (the mean of spots tagged with BRC is near those spots, not near BRC).
//
// Extend when fixing airport data or adding altAirports. Prefer published
// airport reference points (terminal / ARP), not city centers.

export interface AirportCoords {
  lat: number;
  lon: number;
}

/** Hand-curated IATA → lat/lon. Incomplete by design; audit flags unknowns. */
export const AIRPORT_COORDS: Record<string, AirportCoords> = {
  // Argentina — Puerto Madryn / Trelew / wrong-hub regression
  PMY: { lat: -42.7592, lon: -65.1027 }, // El Tehuelche, Puerto Madryn
  REL: { lat: -43.2105, lon: -65.2703 }, // Almirante Zar, Trelew
  BRC: { lat: -41.1512, lon: -71.1575 }, // Bariloche (wrong for Madryn)
  EZE: { lat: -34.8222, lon: -58.5358 },
  AEP: { lat: -34.5592, lon: -58.4156 },

  // Cape Verde
  SID: { lat: 16.7414, lon: -22.9494 }, // Sal
  BVC: { lat: 16.1365, lon: -22.8889 }, // Boa Vista
  VXE: { lat: 16.8331, lon: -25.0586 }, // São Vicente (Cesária Évora)
  RAI: { lat: 14.9245, lon: -23.4935 }, // Praia

  // Italy — Punta Penne / Apulia
  BDS: { lat: 40.6576, lon: 17.9472 }, // Brindisi
  BRI: { lat: 41.1389, lon: 16.7606 }, // Bari

  // Common kite hubs (audit coverage)
  XRY: { lat: 36.7446, lon: -6.0601 },
  TFS: { lat: 28.0445, lon: -16.5725 },
  LPA: { lat: 27.9319, lon: -15.3866 },
  ACE: { lat: 28.9455, lon: -13.6052 },
  FUE: { lat: 28.4527, lon: -13.8638 },
  CPT: { lat: -33.9715, lon: 18.6021 },
  MRU: { lat: -20.4302, lon: 57.6836 },
  SSH: { lat: 27.9773, lon: 34.395 },
  HRG: { lat: 27.1783, lon: 33.7994 },
  RAK: { lat: 31.6069, lon: -8.0363 },
  AGA: { lat: 30.325, lon: -9.4131 },
  CFU: { lat: 39.6019, lon: 19.9117 },
  TPS: { lat: 37.9114, lon: 12.488 },
  PMO: { lat: 38.176, lon: 13.091 },
  NAP: { lat: 40.886, lon: 14.2908 },
  GDN: { lat: 54.3776, lon: 18.4662 },
  WAW: { lat: 52.1657, lon: 20.9671 },
  ORF: { lat: 36.8946, lon: -76.2012 },
  YGR: { lat: 47.4247, lon: -61.7781 },
  ANU: { lat: 17.1367, lon: -61.7927 },
  BGI: { lat: 13.0746, lon: -59.4925 },
  AUA: { lat: 12.5014, lon: -70.0152 },
  CUR: { lat: 12.1889, lon: -68.9598 },
  BON: { lat: 12.131, lon: -68.2685 },
  SXM: { lat: 18.041, lon: -63.109 },
  GIB: { lat: 36.1512, lon: -5.3497 },
  AMS: { lat: 52.3086, lon: 4.7639 },
  LHR: { lat: 51.47, lon: -0.4543 },
  YUL: { lat: 45.4706, lon: -73.7408 },
  YYZ: { lat: 43.6777, lon: -79.6248 },
  JFK: { lat: 40.6413, lon: -73.7781 },
};

export function airportCoordsFor(iata: string): AirportCoords | null {
  const code = iata?.trim().toUpperCase();
  if (!code) return null;
  return AIRPORT_COORDS[code] ?? null;
}
