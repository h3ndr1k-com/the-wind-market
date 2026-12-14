import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "./spots-data";
import { getSpotImageCredit } from "./spot-image-credits";
import { getSpotImage } from "./spot-images";
import generated from "./spot-images.generated.json";

const PLACEHOLDER =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1600&h=900&fit=crop&crop=center";

/** Eye-reviewed wrong heroes forced onto the site placeholder. */
const EYE_REVIEWED_PLACEHOLDER_IDS = [
  "bamfield-bc",
  "british-virgin-islands",
  "carilo",
  "dominica",
  "falmounth",
  "kootenay-lake-bc",
  "taiba-ceara",
  "mar-del-plata-pinamar",
  "sainte-anne-des-plaines",
  "sandbanks",
  "st-vincent",
  "punta-penne",
  "barcelona",
  "genova",
  "hanko-finland",
  "henne-strand",
  "ijmuiden-and-wijk-aan-zee",
  "muiderberg",
  "penhors",
  "ria-de-alvor",
  "sarenal-mallorca",
  "sicily-portopalo",
  "south-of-oslo",
  "stavoren",
  "cape-town",
  "reunion-island",
  "zanzibar",
  "beit-yannai",
  "binhai",
  "diamond-beach",
  "kyushu-fukuoka-japan",
  "jbeil",
  "jebel-ali-beach",
  "jhunan-chunan",
  "kappalady-kalpitya",
  "auckland-glendowie-sandspit",
  "exmouth-wa",
  "geraldton-ocean-view",
  "santa-maria-sal-kite",
  "luanda-mussulo",
  "massawa-eritrea",
  "algiers-plage",
  "lome-togo",
  "livingstone-zambia",
  "kariba-zimbabwe",
  "montserrat-kite",
  "kitava-png",
  "berbera-somalia",
  "odessa-ukraine",
  "kapchagay-kazakhstan",
  "pichilemu-chile",
  "ilha-do-caju-brazil",
  "barra-grande-brazil",
  "lagoinha-brazil",
  "naxos-mikri-vigla",
  "fehmarn-gollendorf",
  "sherman-island-ca",
  "el-gouna-egypt",
  "soma-bay-egypt",
  "ninh-thuan-vietnam",
  "panglao-philippines",
  "aqaba-jordan",
  "jeju-korea",
  "pingtan-china",
  "taitung-taiwan",
  "penghu-taiwan",
  "langkawi-malaysia",
  "gold-coast-au",
  "fiji-nadi",
  "bora-bora-french-polynesia",
  "tahiti-papeete",
  "queenstown-nz",
  "lake-aremar-nicaragua",
  "la-union-el-salvador",
  "los-barriles-baja",
  "sherbrooke-qc",
  "punta-canal-jamaica",
  "mar-del-plata-ar",
  "hyeres-france",
  "brouwersdam-nl",
  "cadzand-nl",
  "labege-lac",
  "punta-san-juan-peru",
  "playa-brava-chile",
  "bel-ombre-mauritius",
  "praslin-seychelles",
  "nosy-iranja-madagascar",
  "ifaty-madagascar",
  "sidi-ifni-morocco",
  "hammamet-tunisia",
  "djerba-tunisia",
  "kappel-creek-cyprus",
  "urla-turkey",
  "kouremenos-crete",
  "kos-kite",
  "punta-pellaro-italy",
  "laguna-de-rocha-extra",
  "prea-ceara",
  "icarai-de-amontada",
  "macapa-brazil",
  "palomino-colombia",
  "pozo-izquierdo",
  "jandia-fuerteventura",
  "la-santa-lanzarote",
  "hood-river-event-site",
  "corpus-christi-cole-park",
  "outer-banks-avon",
  "cape-hatteras-waves",
  "curacao-sint-michiel",
  "long-beach-tobago",
  "anguilla-meads-bay",
  "st-lucia-vigie",
  "nassau-junkanoo",
  "puerto-plata-kitesurf-city",
  "las-terrenas-dr",
  "bavaro-punta-cana",
  "boa-vista-praia-de-chaves",
  "sal-kite-beach-club",
  "marsa-alam-lagoon",
  "zanzibar-jambiani",
  "pemba-tanzania",
  "malindi-kenya",
  "port-elizabeth-sardinia-bay",
  "trincomalee-sri-lanka",
  "mandvi-india",
  "rameswaram-india",
  "diu-india",
  "kovalam-india",
  "phu-quoc-vietnam",
  "sumbawa-super-suck",
  "clark-philippines",
  "pagudpud",
  "ras-al-khaimah-al-hamra",
  "abu-dhabi-yas",
  "bahrain-amwaj-south",
  "kuwait-messilah",
  "salalah-oman",
  "haifa-kite",
  "okinawa-yomitan",
  "fukuoka-itoshima",
  "hainan-sanya",
  "weihai-china",
  "qingdao-china",
  "rottnest-wa",
  "karratha-wa",
  "sydney-botany-bay",
  "newcastle-stockton",
  "auckland-takapuna",
  "suva-fiji",
  "rarotonga-muri",
  "apia-samoa",
  "nuku-alofa-tonga",
  "guam-tumon",
  "saipan-micro",
  "palau-koror",
  "los-canos-de-meca",
  "bolonia-spain",
  "alghero-sardinia",
  "rimini-italy",
  "lefkada-milos-beach",
  "zakynthos-laganas",
  "karpathos-afratis",
  "uk-rhosneigr",
  "latvia-jurmala",
  "lithuania-nida",
  "poland-hel",
  "montenegro-ulcinj",
  "albania-durres",
  "georgia-batumi",
  "iceland-reykjanes",
  "faroe-torshavn",
  "greenland-nuuk",
  "canada-wasaga",
  "canada-kitimat",
  "argentina-pinamar",
  "chile-arica",
  "ecuador-playa-brujas",
] as const;

describe("spot hero images", () => {
  it("remote Commons URLs are keyed by a live catalog spot id", () => {
    const ids = new Set(KITE_SPOTS.map((s) => s.id));
    for (const [id, entry] of Object.entries(generated)) {
      if (!String(entry.url).startsWith("https://upload.wikimedia.org/")) continue;
      expect(ids.has(id), id).toBe(true);
    }
  });

  it("remote Wikimedia heroes stay on the Commons upload CDN", () => {
    for (const [id, entry] of Object.entries(generated)) {
      if (entry.source !== "wikimedia") continue;
      if (!String(entry.url).startsWith("http")) continue;
      expect(entry.url, id).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    }
  });

  it("resolves a generated hero by spot id instead of the Unsplash placeholder", () => {
    const hit = Object.entries(generated).find(
      ([id, entry]) => getSpotImage(id) === entry.url && entry.url !== PLACEHOLDER,
    );
    expect(hit).toBeTruthy();
    const [id, entry] = hit!;
    expect(getSpotImage(id)).toBe(entry.url);
    expect(getSpotImage(id)).not.toBe(PLACEHOLDER);
  });

  it("falls back to the Unsplash placeholder for unknown ids", () => {
    expect(getSpotImage("not-a-real-spot")).toBe(PLACEHOLDER);
    expect(getSpotImage(null)).toBe(PLACEHOLDER);
  });

  it("uses the curated Kalpitiya Lagoon hero", () => {
    expect(getSpotImage("kalpitiya-lagoon")).toBe("/images/spots/kalpitiya-lagoon.jpg");
  });

  it("never resolves Apeldalsviken to the TBC / children Wikimedia archive URL", () => {
    const tbc =
      "https://upload.wikimedia.org/wikipedia/commons/3/3e/MR2_1126_TBC_sjuka_barn_badar_i_Lilla_Apelviken.jpg";
    expect(Object.hasOwn(generated, "sweden-apeldalsviken")).toBe(false);
    expect(JSON.stringify(generated)).not.toMatch(/TBC_sjuka|TBC sjuka/i);
    expect(getSpotImage("sweden-apeldalsviken")).toBe(PLACEHOLDER);
    expect(getSpotImage("sweden-apeldalsviken")).not.toBe(tbc);
  });

  it("forces the Aceh kite-camp watermark cover to the Unsplash placeholder", () => {
    expect(getSpotImage("aceh")).toBe(PLACEHOLDER);
  });

  it("forces 177 eye-reviewed wrong heroes onto the Unsplash placeholder", () => {
    expect(EYE_REVIEWED_PLACEHOLDER_IDS).toHaveLength(177);
    const catalog = new Set(KITE_SPOTS.map((s) => s.id));
    for (const id of EYE_REVIEWED_PLACEHOLDER_IDS) {
      expect(catalog.has(id), id).toBe(true);
      expect(getSpotImage(id), id).toBe(PLACEHOLDER);
      expect(Object.hasOwn(generated, id), id).toBe(false);
    }
  });
});

describe("photo credits", () => {
  it("credits every Wikimedia photo a spot shows", () => {
    const uncredited = KITE_SPOTS.filter(
      (s) => getSpotImage(s.id).startsWith("https://upload.wikimedia.org/") && !getSpotImageCredit(s.id),
    ).map((s) => s.id);
    expect(uncredited, "run: node scripts/fetch-image-credits.mjs").toEqual([]);
  });
});
