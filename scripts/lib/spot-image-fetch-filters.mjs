/**
 * Title / URL filters shared by scripts/fetch-spot-images.mjs.
 * Keep medical, children, and known-bad Commons files out of the catalog.
 */

/** Permanent rejects — exact Commons titles or URL path fragments. */
export const PERMANENT_SKIP_TITLES = [
  "File:MR2 1126 TBC sjuka barn badar i Lilla Apelviken.jpg",
];

export const PERMANENT_SKIP_URL_FRAGMENTS = [
  "MR2_1126_TBC_sjuka_barn_badar_i_Lilla_Apelviken",
];

/** Titles that are never acceptable as kite-spot heroes. */
export const SKIP_PATTERNS = [
  /flag/i,
  /coat[\s_-]+of[\s_-]+arms/i,
  /brasao/i,
  /bandeira/i,
  /seal\b/i,
  /emblem/i,
  /logo/i,
  /icon/i,
  /blason/i,
  /escudo/i,
  /map\b/i,
  /mapa/i,
  /plano/i,
  /location[\s_-]*map/i,
  /locator/i,
  /diagram/i,
  /satellite/i,
  /orthophoto/i,
  /dem\b/i,
  /topograph/i,
  /svg$/i,
  /\.tif$/i,
  /\.tiff$/i,
  /signature/i,
  /qr[-_]?code/i,
  /pictogram/i,
  /symbol/i,
  /banner/i,
  /infobox/i,
  /portrait/i,
  /headshot/i,
  /ww1/i,
  /world[\s_-]*war/i,
  /botanical/i,
  /scheffel/i,
  /cedar[\s_-]*point/i,
  // Content safety — medical / children / hospital archives
  /\bTBC\b/i,
  /\btubercul/i,
  /\bhospital\b/i,
  /\bmedical\b/i,
  /\bclinic\b/i,
  /\bsanatori/i,
  /\bsjuka\b/i,
  /\bbarn\b/i,
  /\bchildren\b/i,
  /\bchild\b/i,
  /\bkids?\b/i,
  /\benfants?\b/i,
  /\bnursing\b/i,
  /\bpatient/i,
  /\bwound/i,
  /\bautopsy\b/i,
  /\bcemetery\b/i,
  /\bgrave(yard|stone)?\b/i,
  /\bcorpse\b/i,
  /\bnude\b|\bnudity\b|\bnaked\b/i,
];

const STOP_TOKENS = new Set([
  "beach",
  "kite",
  "lagoon",
  "island",
  "the",
  "and",
  "extra",
  "west",
  "port",
  "point",
  "bay",
  "lake",
  "park",
  "club",
  "south",
  "north",
  "east",
  "avenue",
  "street",
  "gazebo",
  "atlantis",
  "theatre",
  "theater",
]);

export function tokensOf(s) {
  return String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !STOP_TOKENS.has(t));
}

export function stripParens(name) {
  return name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
}

/** Prefer place / coastline / island context over random rider close-ups. */
export function landscapeScore(title) {
  let n = 0;
  if (
    /beach|playa|praia|lagoon|lagune|bay|baie|coast|shore|harbour|harbor|port|island|isla|aerial|panorama|landscape|skyline|cliff|dune|reef|ocean|sea\b|strand|costa|cape\b|peninsula/i.test(
      title,
    )
  ) {
    n += 6;
  }
  if (/kite|kitesurf|windsurf|kiteboard|sailing|wind\b/i.test(title)) n += 2;
  if (/city|town|village|mosque|church|street|sunset|sunrise/i.test(title)) n += 2;
  if (
    /fish|bird|insect|flower|fungus|portrait|person|museum|stamp|coin|aircraft|car\b|selfie|gopro|close[- ]?up|surfer|rider|athlete/i.test(
      title,
    )
  ) {
    n -= 5;
  }
  if (/\bTBC\b|hospital|medical|children|barn\b|sjuka/i.test(title)) n -= 20;
  return n;
}

export function isPermanentlySkipped({ title, url } = {}) {
  const t = String(title ?? "");
  const u = String(url ?? "");
  if (PERMANENT_SKIP_TITLES.some((skip) => t === skip || t.endsWith(skip.replace(/^File:/, "")))) {
    return true;
  }
  if (PERMANENT_SKIP_URL_FRAGMENTS.some((frag) => u.includes(frag) || t.includes(frag))) {
    return true;
  }
  return false;
}

export function isRealPhotoTitle(title) {
  if (!title) return false;
  if (isPermanentlySkipped({ title })) return false;
  return !SKIP_PATTERNS.some((rx) => rx.test(title));
}

/**
 * Relevance against spot name / country / title hints.
 * Bare country match is not enough — require place tokens or a strong landscape title.
 */
export function isRelevant(spot, text, titleHints = {}) {
  const fileTitle = String(text ?? "");
  const hay = fileTitle
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!hay) return false;
  if (isPermanentlySkipped({ title: fileTitle })) return false;
  if (!isRealPhotoTitle(fileTitle)) return false;

  const hinted = tokensOf(titleHints[spot.id] || "");
  if (hinted.some((t) => hay.includes(t))) return true;

  const countryHit = tokensOf(spot.country).some((t) => hay.includes(t));
  const names = tokensOf(stripParens(spot.name)).filter((t) => t.length > 5);
  const nameHit = names.some((t) => hay.includes(t));
  const score = landscapeScore(fileTitle);

  if (nameHit && countryHit) return true;
  if (nameHit && score >= 6) return true;
  // Country alone only when the title clearly looks like a place/coast hero.
  if (countryHit && score >= 6) return true;
  return false;
}
