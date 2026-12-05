// Spot id aliases. No "@/..." imports: next.config.ts loads this file
// (through canonical-redirects.ts) to emit 301s.

/**
 * Retired spot id → the id that replaced it. ACTIVE: stored ids (favorites,
 * alerts, trips, reviews) resolve through resolveSpotId(), and
 * /spots/<old> answers a 301 to /spots/<new>.
 *
 * Keep in sync with data/kitespots/catalog-overrides.json "idRenames"
 * (enforced by spot-aliases.test.ts). Merged duplicates are added here once
 * the surviving slug is chosen — see PENDING_DUPLICATE_MERGES.
 */
export const SPOT_ID_ALIASES: Readonly<Record<string, string>> = {
  "punta-tiburon-columbia": "punta-tiburon-colombia",
};

/**
 * Same place listed more than once in the catalog. INACTIVE: nothing
 * resolves or redirects until Hendrik picks the surviving slug per group
 * (first id = proposed keeper). To activate a group: map the other ids to
 * the keeper in SPOT_ID_ALIASES and drop them from the catalog build.
 */
export const PENDING_DUPLICATE_MERGES: ReadonlyArray<readonly string[]> = [
  ["aruba-fisherman-hut", "fisherman-s-hut"],
  ["atlantis", "bonaire-atlantis"],
  ["silver-rock-barbados", "silver-rock-beach"],
  ["anguilla-meads-bay", "mead-s-bay"],
  ["cape-hatteras", "hatteras-nc"],
  ["la-ventana", "la-ventana-baja"],
  ["isla-blanca-cancun", "isla-blanca-mexico"],
  ["mui-ne-bay", "muine-vietnam", "mui-ne-beach"],
  ["le-morne-mauritius", "le-morne"],
  ["cabarete-kite-beach", "cabarete"],
  ["sylt", "sylt-germany"],
  ["varadero", "cabarete-cuba"],
  ["squamish-bc", "squamish"],
  ["pirlanta", "pirlanta-beach"],
  ["north-frigate-bay", "st-kitts-frigate-bay"],
  ["watamu", "watamu-kenya"],
  ["beit-yannai", "beit-yanay"],
  ["el-palo-malaga", "playas-el-palo-malaga"],
  ["hood-river-event-site", "hood-river-gorge-or"],
  ["kailua-oahu-extra", "oahu-hawaii"],
  ["parnu-estonia", "estonia-parnu-extra"],
  ["sydney-botany-bay", "sydney-dolls-point"],
  ["eilat-kite-beach", "eilat"],
  ["koh-samui-chaweng-beach", "koh-samui-chaweng"],
  ["cumbuco-ceara", "cumbuco-brazil-extra"],
  ["sicily-lo-stagnone", "isole-dello-stagnone"],
  ["ras-sudr", "ras-sudr-egypt"],
  ["punta-del-este-uy", "punta-del-este"],
  ["valdevaqueros-tarifa", "tarifa-valdevaqueros-dunes"],
  ["croatia-bol-brac", "brac-bol"],
  ["hua-hin", "hua-hin-thailand"],
  ["vung-tau", "vung-tau-vietnam"],
  ["florianopolis-br", "campeche-florianopolis"],
  ["abu-dhabi-yas", "yas-island-yas-abu-dhabi"],
  ["alacati", "alaçati-turkey"],
  ["buzios-brazil", "buzios"],
  ["peniche-portugal", "peniche"],
  ["soma-bay-egypt", "hurghada-soma-bay-extra"],
  ["sardinia-porto-pollo", "porto-pollo-sardinia"],
  ["tel-aviv-kite", "tel-aviv"],
];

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

/** 301s for every active alias (consumed by next.config.ts). */
export function spotAliasRedirects(): Array<{ source: string; destination: string; permanent: true }> {
  return Object.keys(SPOT_ID_ALIASES).map((from) => ({
    source: `/spots/${from}`,
    destination: `/spots/${resolveSpotId(from)}`,
    permanent: true as const,
  }));
}
