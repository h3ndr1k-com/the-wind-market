import type { TypicalSource } from "@/lib/route-typical-source";

export type WaterCondition = "flat" | "wave" | "chop";
export type SkillLevel = "beginner" | "intermediate" | "advanced";

// 8-way compass buckets. Wind direction in meteorology = direction wind
// BLOWS FROM. A spot's `usableDirections` is the set of compass buckets
// that are onshore or side-on for that spot (i.e. the wind is safe / rideable).
// Anything NOT in this list is effectively offshore from the spot.
export type CompassDirection = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export interface KiteLocation {
  slug: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  nearestAirport: string;
  description?: string;
  bestMonths: number[];
}

export type Continent = "Americas" | "Europe" | "Africa" | "Asia" | "Oceania";

/** Catalog visibility tier. Tier A = fly-to + airport (trending/wind poll). */
export type CatalogTier = "A" | "B" | "C";

export interface NearbyHotel {
  name: string;
  bookingCode: string; // Booking.com property ID, opaque
}

export interface KiteSpot {
  id: string;
  locationSlug: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  conditions: WaterCondition[];
  skillLevels: SkillLevel[];
  bestMonths: number[];
  nearestAirport: string;
  // Optional nearby commercial airports (≤150 km) priced alongside
  // nearestAirport — deals/Check flight take the cheapest of the set.
  // Example: Punta Penne nearest BDS + alt BRI.
  altAirports?: string[];
  description?: string;
  // Authoritative-list passthrough (from kitespots/Liste de Spots.xlsx).
  closestCity?: string;
  nearbyHotels?: NearbyHotel[];
  sourceId?: number;        // DB Spot ID from the source spreadsheet
  references?: string;      // freeform References cell
  continent?: Continent;    // coarse 5-bucket grouping from XLSX section header
  // Catalog tier (Tier A = homepage/trending poll pool). Inferred when omitted.
  catalogTier?: CatalogTier;
  // Climatology from Open-Meteo (ECMWF IFS 2017-2024, 8-yr historical wind).
  // 12-element arrays, index 0 = January.
  meanWindKtsByMonth?: number[];    // mean daytime (8-18 local) wind speed in knots; legacy fallback
  kiteableHoursByMonth?: number[];  // avg hours/day with wind >= 12 kts (riding threshold, 9-18 local); method in climatologyMethod
  // 12 once kiteableHoursByMonth counts hours >= 12 kt (measured, or converted
  // from the old >= 15 kt data by scripts/convert_climatology_to_12kt.mjs).
  climatologyThresholdKts?: number;
  // Where the climatology was sampled and how (scripts/refresh_climatology_from_ts.py).
  // Usually the nearest open-water model cell, not the spot's own coordinate.
  climatologyLat?: number;
  climatologyLon?: number;
  climatologyMethod?: string;
  // true when kiteableHoursByMonth is ESTIMATED from meanWindKtsByMonth
  // (empirical knots→hours curve, scripts/fix_legacy_knots_climatology.mjs) or
  // converted from >= 15 kt hours (hours15To12, src/lib/kts-to-hours.ts) rather than
  // counted from hourly ERA5. Cleared by refresh_climatology_from_ts.py.
  climatologyEstimated?: boolean;
  // Mean daytime (9-18 local) air temperature per month, °C, from ERA5
  // (refresh_climatology_from_ts.py). Absent → typicalAirTempC estimates it.
  meanAirTempCByMonth?: number[];
  // Cluster ID for the destination this spot belongs to. Spots sharing a
  // destinationId are reachable from the same airport AND within 120km of
  // each other (single-linkage). /deals aggregates by destinationId. Set
  // automatically by scripts/assign_destination_ids.py; can be overridden
  // manually in spots-data.ts to merge or split clusters (e.g. "aruba"
  // instead of "aua_0").
  destinationId?: string;
  // Realistic trip when the closest airport has no ticketable Duffel inventory.
  // When set, `nearestAirport` is REWRITTEN to the commercial hub you'd actually
  // buy a ticket to (e.g. BGI for Bequia), and this block describes the local
  // leg from hub → spot (ferry, drive, small plane, boat, shuttle). Populated
  // for ~20-50 spots by scripts/audit_indirect_airports.py (Plan 03.2-02).
  // Most spots have no transfer — they're direct flights and this field is undefined.
  transfer?: {
    fromAirport: string;            // commercial hub IATA the ticket lands at, e.g. "BGI"
    mode: "ferry" | "drive" | "small-plane" | "boat" | "shuttle";
    approxDurationHours: number;    // e.g. 1.0 = 1hr; stored as approx so stale data isn't precision-misleading
    approxCostUsd?: number;         // optional, e.g. 35 = $35 one-way per person
    notes?: string;                 // optional freeform, e.g. "ferries every 2hrs from Bridgetown"
  };
  // Derived from OSM coastlines (script staged in .tmp/spot-directions.json).
  // Optional so existing data without direction info keeps rendering.
  shoreNormalDeg?: number;          // compass bearing water → land (0-359)
  usableDirections?: readonly CompassDirection[];
  directionConfidence?: "high" | "medium" | "low" | "unknown";
}

export interface HourlyWind {
  time: string;
  isDay?: boolean;
  windSpeedKts: number;
  windDirectionDeg: number;
  gustSpeedKts: number;
  temperatureC?: number;
  precipitationMm?: number;
  // From Open-Meteo marine endpoint. Null for inland spots (no marine coverage).
  seaTempC?: number;
  waveHeightM?: number;
}

export interface RankedSpot {
  spot: KiteSpot;
  windScore: number;
  proximityScore: number;
  compositeScore: number;
  avgWindSpeedKts: number;
  peakWindSpeedKts: number;
  dominantDirection: number;
  forecast: HourlyWind[];
  // Compact homepage-summary fields. When present, Trending cards do not need
  // the full ~336-point hourly forecast payload for each candidate.
  rideableHoursPct?: number;
  avgGustSpeedKts?: number;
  // Filled in by rankSpotsForWindow (flex/fixed trip windows)
  kiteableDays?: number;
  totalDays?: number;
  // Trip days past the live forecast, filled with typical (climatology)
  // wind by blendForecastWithClimatology. Included in totalDays.
  typicalDays?: number;
  // Day-weighted mean daytime air temperature over the trip (forecast where
  // available, typical otherwise). Below COLD_TRIP_C the trip ranks lower.
  tripAirTempC?: number;
  kiteableDaysPct?: number; // 0..100
  minWindKts?: number; // threshold used to compute the above
  // Distance decay applied to kiteableDaysPct for the trip-ranking sort.
  // = kiteableDaysPct * exp(-distance_km / 5000). Used as the primary sort
  // key so Aruba doesn't outrank Byron Bay for a Sydney-based kiter.
  // Null when userLocation is unknown (falls back to pure kiteable %).
  tripScore?: number;
}

export interface UserLocation {
  lat: number;
  lon: number;
}

export interface OpenMeteoResponse {
  latitude: number;
  longitude: number;
  hourly: {
    time: string[];
    wind_speed_10m: number[];
    wind_direction_10m: number[];
    wind_gusts_10m: number[];
    is_day?: (number | null)[];
    temperature_2m?: number[];
    precipitation?: number[];
  };
}

export interface OpenMeteoMarineResponse {
  latitude: number;
  longitude: number;
  hourly: {
    time: string[];
    sea_surface_temperature?: (number | null)[];
    wave_height?: (number | null)[];
  };
}

export interface RankedLocation {
  location: KiteLocation;
  bestSpot: RankedSpot;
  spotCount: number;
  avgWindSpeedKts: number;
  compositeScore: number;
}

// --- Search Window Types ---

export type DestinationType = "spot" | "country" | "region" | "world";
export type DateMode = "fixed" | "flex";
export type Region =
  | "North America"
  | "Caribbean"
  | "Central America"
  | "South America"
  | "Europe"
  | "Africa"
  | "Middle East"
  | "Asia"
  | "Oceania";

export interface SearchFilters {
  // Basic
  destinationType: DestinationType;
  destinationValue: string; // spot slug, country name, or region
  dateMode: DateMode;
  departDate: string;
  returnDate: string;
  tripLength: number | null; // days, for flex mode
  // Flex-mode month filter. Empty = "Any" (search next FLEX_HORIZON_MONTHS).
  // Non-empty = restrict flex search to these calendar months. 0-indexed
  // (0=Jan..11=Dec) to match monthIdx used by findSpotsBestMonths /
  // enumerateMonthOptionsForSpot in lib/scoring.ts.
  flexMonths: number[];

  // Advanced — Kite
  waterFlat: boolean;
  waterWave: boolean;
  skillBeginner: boolean;
  skillIntermediate: boolean;
  skillAdvanced: boolean;
  minWindSpeed: number | null;
  minRidingTimePct: number | null;

  // Advanced — Flight
  maxStops: number | null;
  maxDurationHrs: number | null;
  maxPriceUsd: number | null;
  preferredAirlines: string[];
  maxTripLength: number | null;
  /** ISO 4217 display currency override from search/deals filters; null = auto from origin */
  displayCurrency: string | null;
}


// --- Community Types (Phase A: Supabase-backed) ---

// Subset of profiles exposed to other riders via the public_profiles view.
// Always nullable because users may not have filled every identity field yet.
export interface PublicProfile {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  skillLevel: SkillLevel | null;
  homeBase: string | null;
  bio: string | null;
}

// A public profile enriched with community activity, for the Riders tab.
// Counts are computed server-side from spot_reviews / public user_trips.
export interface Rider extends PublicProfile {
  reviewCount: number;
  upcomingTripCount: number;
  recentSpotIds: string[];
}

export type TripVisibility = "public" | "followers" | "private";

export interface Trip {
  id: string;
  userId: string;
  spotId: string;
  destinationId: string | null;
  dateStart: string;        // YYYY-MM-DD
  dateEnd: string;          // YYYY-MM-DD
  visibility: TripVisibility;
  note: string | null;
  createdAt: string;        // ISO timestamp
  profile?: PublicProfile;  // joined for public reads
}

export interface Review {
  id: string;
  userId: string;
  spotId: string;
  rating: number;           // 1-5
  visitDate: string;        // YYYY-MM-DD
  title: string;
  body: string;
  avgWindKts: number | null;
  windDirection: CompassDirection | null;
  gusty: boolean | null;
  waterCondition: WaterCondition | null;
  helpfulCount: number;
  reported: boolean;
  createdAt: string;
  profile?: PublicProfile;
}

// --- Messaging (1:1 request-to-message DMs) ---

export type ConversationStatus = "pending" | "accepted" | "declined";

export interface Conversation {
  id: string;
  userA: string;            // canonical: userA < userB
  userB: string;
  initiatedBy: string;
  status: ConversationStatus;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  lastMessageSenderId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

// Inbox row: the conversation from the current user's perspective.
export interface ConversationSummary {
  conversation: Conversation;
  otherParticipant: PublicProfile;
  unreadCount: number;
  isRequest: boolean;       // pending and I am the recipient → Accept/Decline
  iAmRequester: boolean;
}

export type SeasonLabel = "Prime" | "Shoulder" | "Off Season";

export interface SixMonthOpportunity {
  spot: KiteSpot;
  month: number;               // 1-12
  monthName: string;           // "April"
  year: number;
  seasonScore: number;         // 0-100
  proximityScore: number;
  compositeScore: number;
  seasonLabel: SeasonLabel;
  estimatedKiteableDays: number;
}

// --- Flight Price Types (Phase 2.1) ---

export interface FlightPrice {
  amount: string;           // e.g. "342.00" — string to preserve decimal precision
  currency: string;         // ISO 4217, e.g. "EUR"
  // Canonical USD amount before display-currency conversion. Budget filters
  // use this so a USD threshold is never compared with a CAD/EUR amount.
  amountUsd?: number;
  isRoundTrip: boolean;
  deepLinkUrl: string;      // Skyscanner URL, pre-built — no API key needed
  flightOfferId: string;    // Duffel offer ID — required for Phase 3 booking upgrade
  lastTicketingDate: string | null; // ISO date — null when unavailable
  isMock?: boolean;         // true when server returned mock price (no API token configured)
  // true when the round-trip price is the sum of two independently-cheapest
  // one-way legs (two tickets, not one PNR). Set when Duffel's single round-trip
  // search returns 0 or a thin carrier-locked set — see flight-api.ts split
  // fallback. flightOfferId then references the outbound leg only; Phase 3
  // booking must re-quote both legs rather than treating it as one offer.
  isSplit?: boolean;
  // Which selector produced this fare. Card and Check flight only trust cached
  // rows stamped with the current FARE_BASIS (see lib/fare-selection.ts);
  // older rows came from a Duffel-only, at-most-2-connection search.
  fareBasis?: string;
  fareSource?: "duffel" | "duffel_split" | "travelpayouts";
  /** Whether a second provider quoted within the fare corroboration range. */
  fareCorroborated?: boolean;
  // Optional flight detail extracted from the cheapest Duffel offer's outbound
  // slice. Cards use these to show stops/duration/airline beneath the price.
  // All fields are optional so older cached entries and mock data still validate.
  outboundStops?: number;             // 0 = nonstop, 1 = one stop, etc.
  returnStops?: number;               // stops on the inbound/return slice (round-trips only)
  outboundDurationMin?: number;       // total outbound duration in minutes
  returnDurationMin?: number;         // total return-leg duration in minutes (round-trips only)
  outboundDepartTime?: string;        // ISO timestamp of first segment departure
  outboundArrivalTime?: string;       // ISO timestamp of last segment arrival
  returnDepartTime?: string;          // ISO timestamp of return leg's first segment departure
  returnArrivalTime?: string;         // ISO timestamp of return leg's last segment arrival
  carrier?: string;                   // marketing carrier name, e.g. "Air Canada"
  carrierIata?: string;               // 2-letter IATA, e.g. "AC"
  // true when no fare met the requested max-stops cap and we fell back to the
  // cheapest available so the card can label it ("no nonstop available") rather
  // than hide a thin route. See flight-api.ts fetchCheapestPrice.
  stopsExceedFilter?: boolean;
  // Rolling 90-day median + outlier classification for this exact route.
  // Populated server-side by /api/flights/price from `flight_price_history`.
  // Drives the "Best Deal" sort on /deals — see DealsClient bestPrice
  // comparator. All four fields are optional; absent on routes with
  // <MIN_SAMPLES_FOR_DEAL (3) historical observations or when the median
  // lookup failed.
  median90d?: number | null;          // amount in same currency as `amount`
  sampleCount?: number;               // # observations in 90-day window
  isDeal?: boolean;                   // price <= 70% of median AND samples >= 3
  discountPct?: number;               // (median - amount) / median * 100; 0 unless samples >= 3 and below median
  typicalSource?: TypicalSource;
  // When this provider quote was actually checked. Discovery cards surface
  // this explicitly and may keep an older real fare while a quiet refresh
  // fails; it must never be replaced with "now" merely because the cache was
  // read now.
  priceCheckedAt?: string;
  // True when this cached fare was quoted for OTHER dates in the same month
  // (same route + trip length) because no exact-date row exists yet. It is a
  // real fare, but not for the dates on the card — surfaces must label it as
  // an estimate and never hand it off as the quoted price.
  datesApproximate?: boolean;
  // Set when /api/flights/price?live=1 could not re-quote (spend gate / Duffel
  // error) and returned the L2 discovery cache instead of a hard error.
  liveDegraded?: boolean;
  // When Travelpayouts/Aviasales has a meaningfully cheaper month/cached fare
  // for the same route than the Duffel (or Duffel-seeded) headline price.
  // UI: "seen from $X on other sites" — not the bookable headline.
  elsewhereFrom?: {
    amount: string;
    currency: string;
    deepLinkUrl: string;
  };
}

// --- User Profile Types ---
// Lives in localStorage in Phase 2; migrates to Supabase in v4.

export type NotificationChannel = "email" | "sms";

// `board` is the legacy kiteboard type — kept as-is so existing user
// profiles in localStorage don't lose their kite boards on this migration.
// Wing + windsurf gear types are explicit prefixes so future filters can
// scope by sport without parsing the string.
export type GearType =
  | "kite"
  | "board"
  | "bar"
  | "harness"
  | "wetsuit"
  | "wing"
  | "wing_board"
  | "wing_foil"
  | "windsurf_sail"
  | "windsurf_board";

export type WindSpeedUnit = "knots" | "mph" | "kmh" | "ms" | "beaufort";

// User-tunable display preferences. Currency is null = "auto-detect from origin
// airport"; an explicit ISO 4217 code overrides auto-detection everywhere.
// Wind unit is always set (defaults to knots — the kiter native unit).
export interface Preferences {
  currency: string | null;
  windSpeedUnit: WindSpeedUnit;
}

export interface NotificationPreferences {
  channels: NotificationChannel[];
  watchSpotIds: string[];           // spots to watch; [] means "use home base region"
  watchAirport: string;             // IATA — used for flight-deal alerts
  windThresholdKts: number;         // minimum "good wind" in knots
  windThresholdPct: number;         // 0-100; min % of forecast days that must be kiteable at windThresholdKts
  maxFlightPriceUsd: number | null; // null = any price is interesting
  // The three alert types the user can subscribe to. Toggling these on/off
  // is exposed both in the top-nav bell popover and the profile alerts section.
  alertWind: boolean;               // ping when wind ≥ windThresholdKts
  alertFlight: boolean;             // ping when flight price ≤ maxFlightPriceUsd
  alertWindValue: boolean;          // ping when wind-value stars ≥ minWindValueStars
  minWindValueStars: number;        // 1.0–5.0, threshold for the wind-value alert
}

export interface FavoriteSpot {
  city: string;                     // free-form city name (e.g. "Byron Bay")
  country: string;                  // country name (e.g. "Australia")
  spotId?: string;                  // optional back-pointer to curated KITE_SPOTS
  rating: number;                   // 1-5 stars
  note: string;                     // personal memory / what they liked
  visitedAt: string;                // ISO date (YYYY-MM-DD)
}

export interface GearItem {
  id: string;
  type: GearType;
  brand: string;
  model: string;
  size: string;                     // e.g. "12m", "139cm"
  favorite: boolean;
}

export interface UserProfile {
  name: string;
  avatarUrl: string;                // data URL or external URL; empty = initials fallback
  skillLevel: SkillLevel;
  bio: string;
  homeBase: string;                 // city, country
  homeAirport: string;              // IATA
  email: string;
  phone: string;
  weightKg: number | null;          // rider weight in kilograms; null = not set
  notifications: NotificationPreferences;
  favoriteSpots: FavoriteSpot[];
  gear: GearItem[];
  preferences: Preferences;
  // ISO timestamp set the moment the user submits the welcome form. Used by
  // RequireProfile to decide whether to nag — once set, the banner stays
  // hidden even if the user later edits or clears individual fields.
  completedAt: string | null;
}

// Deal alert: user wants a ping when a spot's price drops below a threshold
// OR its Wind Value climbs above a threshold (OR either — at least one must
// be set, enforced by DB constraint `at_least_one_trigger`).
// Persisted in Supabase user_alerts, owned by a verified account.
export interface UserAlert {
  id: string;
  userId: string;
  email: string;
  spotId: string;
  origin: string;         // IATA
  destination: string;    // IATA
  departDate: string; // YYYY-MM-DD
  returnDate: string;   // YYYY-MM-DD
  priceThresholdUsd: number | null;
  minWindValueStars: number | null;
  active: boolean;
  snoozedUntil: string | null;    // ISO timestamp
  lastTriggeredAt: string | null; // ISO timestamp
  createdAt: string;              // ISO timestamp
}

// Shape accepted by POST /api/alerts (fields the client sends).
// The server fills id/active/snoozed/createdAt/lastTriggeredAt.
export interface CreateUserAlertInput {
  spotId: string;
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  priceThresholdUsd: number | null;
  minWindValueStars: number | null;
}
