// Curated catalog of kitesurfing brands and their best-known models, scoped by
// gear type. Drives the dropdown suggestions in <ProfileGear>.
//
// Free-form values are still accepted everywhere — the catalog only powers
// suggestions, not validation. So if a brand or model isn't here, the user
// can still type it.
//
// HOW TO EXTEND: open this file and add a brand or model. The Profile Quiver
// will pick it up automatically — no code changes needed elsewhere.

import { GearType } from "@/types";

type BrandModelMap = Record<string, string[]>;

// Top-level: GearType → Brand → list of well-known models.
// Models are roughly ordered by popularity/recency within each brand.
export const GEAR_CATALOG: Record<GearType, BrandModelMap> = {
  kite: {
    Duotone: ["Evo", "Neo", "Rebel", "Dice", "Juice", "Mono", "Vegas"],
    North: ["Reach", "Orbit", "Carve", "Pulse", "Code Zero"],
    Cabrinha: ["Switchblade", "Drifter", "FX", "Moto", "AV8", "Contra"],
    Core: ["GTS", "XR", "Nexus", "Section", "Free"],
    Naish: ["Pivot", "Boxer", "Triad", "Slash"],
    "F-One": ["Bandit", "Diablo", "Trust", "WTF?!", "Breeze"],
    Ozone: ["Edge", "Reo", "Catalyst", "Enduro", "Zephyr"],
    Airush: ["Lithium", "Union", "Wave", "Ultra"],
    Eleveight: ["RS", "FS", "OS", "WS", "XS", "PS"],
    Slingshot: ["Rally GT", "Code", "Ghost", "SST", "Phantom"],
    Best: ["TS", "GP", "Cabo", "Roca"],
  },
  board: {
    Duotone: ["Jaime", "Gambler", "Whip", "Pace", "Select"],
    North: ["Atmos", "Astra", "Pace", "Quest"],
    Cabrinha: ["Spectrum", "Stylus", "Ace", "XO"],
    "F-One": ["Trax", "Magnet", "Acid", "Mitu"],
    Slingshot: ["Misfit", "Refraction", "Asylum"],
    CrazyFly: ["Raptor", "Allround", "Acton"],
    Naish: ["Drive", "Stomp", "Motion"],
    Airush: ["Apex", "Livewire", "Diamond"],
    Core: ["Choice", "Fusion", "Ripper"],
  },
  bar: {
    Duotone: ["Click Bar", "Trust Bar"],
    North: ["Navigator", "Trust Bar"],
    Cabrinha: ["Overdrive 1X", "Quickloop"],
    Core: ["Sensor 3 Pro", "Sensor 3"],
    Naish: ["Torque ATB"],
    "F-One": ["Linx Bar", "Monolith"],
    Ozone: ["Click-In Loop", "Contact V4"],
    Airush: ["Core Bar"],
    Eleveight: ["CS V2"],
  },
  harness: {
    Mystic: ["Majestic X", "Stealth", "Warrior", "Gem"],
    Ride_Engine: ["Elite Carbon", "Hex Core", "Saber"],
    Ion: ["Apex Curv", "Riot Curv", "Nova Curv"],
    Manera: ["Exo", "Pulse"],
    Prolimit: ["Vapor", "Type-T"],
    Dakine: ["Pyro", "C-2"],
  },
  wetsuit: {
    Mystic: ["Marshall", "Majestic", "Brand"],
    Ion: ["Seek Amp", "Element", "Onyx"],
    Prolimit: ["Mercury", "Predator", "Fire"],
    Manera: ["Magma", "Seafarer", "X10D"],
    "O'Neill": ["Hyperfreak", "Psycho One", "Epic"],
    Rip_Curl: ["Flashbomb", "Dawn Patrol", "E-Bomb"],
    Patagonia: ["R1 Yulex", "R2 Yulex", "R3 Yulex"],
  },
  wing: {
    Duotone: ["Unit", "Slick", "Echo"],
    Ozone: ["Flux", "Fluxz V2", "WASP"],
    Cabrinha: ["Mantis", "Crosswing"],
    "F-One": ["Strike", "Strike CWC"],
    North: ["Nova", "Loft"],
    Naish: ["S27 Wing-Surfer", "MK4"],
    Armstrong: ["A-Wing XPS", "A-Wing"],
    Ensis: ["Score", "Spirit"],
    Slingshot: ["SlingWing", "Sling Wing V3"],
    Takuma: ["Kujira"],
    Reedin: ["SuperWing"],
    Flysurfer: ["MOJO", "Tao"],
    Gong: ["Drop", "Plus"],
  },
  wing_board: {
    Armstrong: ["MidLength", "WingFoil"],
    "F-One": ["Rocket Wing", "Strike"],
    Cabrinha: ["Macro AIR", "Cohort"],
    Naish: ["Hover Wing", "Hover Wing Air"],
    North: ["Charge", "Code Air"],
    Takuma: ["LOL", "Sword"],
    Slingshot: ["Wing Craft V2"],
    Starboard: ["Wingboard"],
    Fanatic: ["SkyWing", "Sky"],
    Gong: ["Pocket", "Vellum"],
    Sabfoil: ["Pocket"],
  },
  wing_foil: {
    Armstrong: ["HS", "MA", "CF"],
    "F-One": ["Phantom", "Eagle"],
    Axis: ["ART", "BSC", "PNG"],
    Cabrinha: ["H1", "H2"],
    Naish: ["S26 Jet", "S27 Jet"],
    North: ["Sonar", "Reach"],
    Takuma: ["Kujira", "Helium"],
    Slingshot: ["Hover Glide", "Phantasm"],
    Gong: ["Veloce", "Curve"],
    Sabfoil: ["Razor", "Leven"],
  },
  windsurf_sail: {
    North: ["S_Type", "E_Type", "Volt", "Hero"],
    Severne: ["Blade", "Gator", "S-1", "NCX"],
    Goya: ["Mark", "Banzai", "Eclipse"],
    NeilPryde: ["RS:Racing", "Speedster", "Atlas", "Fly"],
    Loft: ["Switchblade", "Lemming", "Skyblade"],
    Duotone: ["S_Pace", "F_Pace", "Super_Hero"],
    "Point-7": ["AC-K", "AC-X", "AC-F"],
    "Gun Sails": ["Rapid", "GSR", "Torro"],
    Gaastra: ["Vapor", "Manic", "IQ"],
    Simmer: ["Style 4XC", "Black Tip", "V-MAX"],
    RRD: ["Fire MK11", "Style Pro", "Move MK6"],
    S2Maui: ["Pyxis", "Banzai"],
    "Hot Sails Maui": ["Smack", "Fire"],
    KA_Sail: ["Koncept", "Race"],
  },
  windsurf_board: {
    Starboard: ["iSonic", "Carve", "Atom IQ", "Futura"],
    Fanatic: ["Falcon", "Gecko", "Stingray", "Grip"],
    "JP Australia": ["Magic Ride", "Super Sport", "X-Cite Ride"],
    Tabou: ["Rocket", "3S", "Pocket"],
    RRD: ["Firemove", "Hardcore Wave", "Freestyle Wave"],
    Goya: ["Bolt", "Custom Quad", "Carrera"],
    Quatro: ["Tempo", "Pyramid", "Cube"],
    Patrik: ["Slalom", "F-Race", "Wave"],
    Severne: ["Dyno", "Fox", "Pyro"],
    Naish: ["Stiletto", "Pivot"],
    Exocet: ["RS Slalom", "Crossover"],
  },
};

// Display brand names (keys may use underscores to avoid spaces in URL/datalist
// IDs). This map gives the human-readable form for any brand whose key differs
// from how it should appear in the UI.
const BRAND_DISPLAY_OVERRIDES: Record<string, string> = {
  Ride_Engine: "Ride Engine",
  Rip_Curl: "Rip Curl",
  KA_Sail: "KA Sail",
};

export function brandDisplayName(brandKey: string): string {
  return BRAND_DISPLAY_OVERRIDES[brandKey] ?? brandKey;
}

export function brandsForType(type: GearType): string[] {
  return Object.keys(GEAR_CATALOG[type]).map(brandDisplayName).sort((a, b) =>
    a.localeCompare(b)
  );
}

// Return the well-known models for a given brand within a given gear type.
// Empty list means: brand isn't in the catalog (user typed a custom one).
// Lookup is case-insensitive and tolerant of underscore/space variants so
// the display name "Ride Engine" still resolves to the catalog key.
export function modelsForBrand(type: GearType, brand: string): string[] {
  if (!brand) return [];
  const normalized = brand.trim().toLowerCase().replace(/\s+/g, "_");
  const entry = Object.entries(GEAR_CATALOG[type]).find(
    ([key]) => key.toLowerCase() === normalized || key.toLowerCase() === brand.trim().toLowerCase()
  );
  return entry ? [...entry[1]] : [];
}
