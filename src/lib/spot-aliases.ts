// Spot id aliases. No "@/..." imports: next.config.ts loads this file
// (through canonical-redirects.ts) to emit 301s.

/**
 * Retired spot id → the id that replaced it. Stored ids (favorites, alerts,
 * trips, reviews) resolve through resolveSpotId(), and /spots/<old> answers
 * a permanent redirect to /spots/<new>.
 *
 * Must cover every idRename, every dropped id and every removal in
 * data/kitespots/catalog-overrides.json (enforced by spot-aliases.test.ts).
 */
export const SPOT_ID_ALIASES: Readonly<Record<string, string>> = {
  "punta-tiburon-columbia": "punta-tiburon-colombia",
  "nordemey": "norderney",
  // Duplicate merges (catalog-overrides.json "merges").
  "aruba-fisherman-hut": "fisherman-s-hut",
  "bonaire-atlantis": "atlantis",
  "silver-rock-beach": "silver-rock-barbados",
  "mead-s-bay": "anguilla-meads-bay",
  "hatteras-nc": "cape-hatteras",
  "la-ventana-baja": "la-ventana",
  "isla-blanca-mexico": "isla-blanca-cancun",
  "muine-vietnam": "mui-ne-bay",
  "mui-ne-beach": "mui-ne-bay",
  "le-morne": "le-morne-mauritius",
  "cabarete-kite-beach": "cabarete",
  "sylt-germany": "sylt",
  "cabarete-cuba": "varadero",
  "squamish-bc": "squamish",
  "pirlanta-beach": "pirlanta",
  "north-frigate-bay": "st-kitts-frigate-bay",
  "watamu-kenya": "watamu",
  "beit-yanay": "beit-yannai",
  "playas-el-palo-malaga": "el-palo-malaga",
  "hood-river-gorge-or": "hood-river-event-site",
  "kailua-oahu-extra": "oahu-hawaii",
  "estonia-parnu-extra": "parnu-estonia",
  "sydney-dolls-point": "sydney-botany-bay",
  "eilat-kite-beach": "eilat",
  "koh-samui-chaweng": "koh-samui-chaweng-beach",
  "cumbuco-brazil-extra": "cumbuco-ceara",
  "isole-dello-stagnone": "sicily-lo-stagnone",
  "ras-sudr-egypt": "ras-sudr",
  "punta-del-este-uy": "punta-del-este",
  "valdevaqueros-tarifa": "tarifa-valdevaqueros-dunes",
  "brac-bol": "croatia-bol-brac",
  "hua-hin-thailand": "hua-hin",
  "vung-tau-vietnam": "vung-tau",
  "campeche-florianopolis": "florianopolis-br",
  "yas-island-yas-abu-dhabi": "abu-dhabi-yas",
  "alaçati-turkey": "alacati",
  "buzios-brazil": "buzios",
  "peniche": "peniche-portugal",
  "hurghada-soma-bay-extra": "soma-bay-egypt",
  "porto-pollo-sardinia": "sardinia-porto-pollo",
  "tel-aviv-kite": "tel-aviv",
  "langebaan-sa": "langebaan",
  "dakhla-morocco": "dakhla-lagoon-morocco",
  "playa-copa-chile": "bahia-inglesa",
  // Removed non-spots (catalog-overrides.json "removals"): old URLs go to
  // the nearest listed spot, which took none of their data.
  "dominica-mero": "dominica",
  "canoa-ecuador": "santa-marianita",
};

/** Follow SPOT_ID_ALIASES to the current id; unknown ids come back unchanged. */
export function resolveSpotId(id: string): string {
  let current = id;
  for (let hops = 0; hops < 5; hops++) {
    const next = SPOT_ID_ALIASES[current];
    if (!next) return current;
    current = next;
  }
  return current;
}

/**
 * The current id plus every retired id that resolves to it. Rows in user
 * data (reviews, trips) keep the id they were written with, so a lookup by
 * spot must match all of them.
 */
export function spotIdsFor(id: string): string[] {
  const current = resolveSpotId(id);
  const retired = Object.keys(SPOT_ID_ALIASES).filter((old) => resolveSpotId(old) === current);
  return [current, ...retired];
}

/** True when a stored spot id (possibly retired) is this spot. */
export function isSameSpot(storedId: string | undefined, spotId: string): boolean {
  return storedId != null && resolveSpotId(storedId) === resolveSpotId(spotId);
}

/** 301s for every active alias (consumed by next.config.ts). */
export function spotAliasRedirects(): Array<{ source: string; destination: string; permanent: true }> {
  return Object.keys(SPOT_ID_ALIASES).map((from) => ({
    source: `/spots/${from}`,
    destination: `/spots/${resolveSpotId(from)}`,
    permanent: true as const,
  }));
}

/**
 * Redirect target for a /spots/<slug> path whose slug is retired, or null.
 * Used by src/proxy.ts for paths next.config redirects can't match
 * (percent-encoded non-ASCII slugs such as /spots/ala%C3%A7ati-turkey).
 */
export function spotAliasRedirectPath(pathname: string): string | null {
  const m = /^\/spots\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const target = resolveSpotId(slug);
  return target === slug ? null : `/spots/${target}`;
}
