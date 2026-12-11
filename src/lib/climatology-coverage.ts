// Spots whose wind the climatology model does not resolve.
//
// The month-by-month numbers come from a ~9 km global model (ECMWF IFS via
// Open-Meteo, nearest sea cell). Lakes, rivers and gorges ride on local
// thermals and channelling that such a model smooths away, so their numbers
// are shown with a "not modelled" mark instead of being presented as a
// forecast-grade average. Hand-maintained: spots-data.ts is generated and
// must not carry this flag.
//
// Ranking is unchanged on purpose (product decision pending: rank last, hide,
// or keep as is).

export type NotModelledReason = "lake" | "river" | "gorge";

export const WIND_NOT_MODELLED: Readonly<Record<string, NotModelledReason>> = {
  "bassin-de-chambly-qc": "river",
  "elk-lake-bc": "lake",
  "hood-river-event-site": "gorge",
  "iles-de-boucherville-qc": "river",
  "isla-de-ometepe": "lake",
  "kapchagay-kazakhstan": "lake",
  "kariba-zimbabwe": "lake",
  "kettle-falls-wa": "lake",
  "kootenay-lake-bc": "lake",
  "labege-lac": "lake",
  "lake-garda-italy": "lake",
  "lake-langano-ethiopia": "lake",
  "lake-of-two-mountains-qc": "lake",
  "livingstone-zambia": "river",
  "malcesine-garda": "lake",
  "metabetchouan-lac-croix": "lake",
  "nimpkish-lake-bc": "lake",
  "nitinat-lake-bc": "lake",
  "parc-national-oka": "lake",
  "plage-des-cantons": "lake",
  "queenstown-nz": "lake",
  "sainte-anne-des-plaines": "lake",
  "sherbrooke-qc": "lake",
  "sherman-island-ca": "river",
  "silvaplana-swiss": "lake",
  "st-timothy-beach-qc": "river",
  "venise-en-quebec": "lake",
};

const REASON_LABEL: Record<NotModelledReason, string> = {
  lake: "lake",
  river: "river",
  gorge: "gorge",
};

/** Why the spot's wind is not modelled, or null when it is. */
export function windNotModelled(spotId: string): NotModelledReason | null {
  return WIND_NOT_MODELLED[spotId] ?? null;
}

/** One-line explanation for a tooltip or caption, or null when modelled. */
export function notModelledNote(spotId: string): string | null {
  const reason = windNotModelled(spotId);
  if (!reason) return null;
  return `Wind not modelled: this is a ${REASON_LABEL[reason]} spot. Its local thermal and channelled winds are too small for the weather model, so these numbers are rough.`;
}
