export type WaterCondition = "flat" | "wave" | "chop";
export type SkillLevel = "beginner" | "intermediate" | "advanced";

export interface KiteSpot {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  conditions: WaterCondition[];
  skillLevels: SkillLevel[];
  bestMonths: number[];
  nearestAirport: string;
  description: string;
}

export interface HourlyWind {
  time: string;
  windSpeedKts: number;
  windDirectionDeg: number;
  gustSpeedKts: number;
}

export interface SpotForecast {
  spot: KiteSpot;
  hourly: HourlyWind[];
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
  /** Whether wind data is from live forecast or climate estimate */
  dataSource: "forecast" | "climate" | "mixed";
  /** Cheapest flight price found (undefined if not yet fetched) */
  flightPrice?: number;
  /** Flight currency code */
  flightCurrency?: string;
  /** ROI score blending wind + flight value + proximity (0-100) */
  roiScore?: number;
  /** Human-readable value label */
  valueLabel?: ValueLabel;
}

export type ValueLabel = "Best value" | "Great value" | "Good value" | "Premium" | "No flights";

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
  };
}

// --- Phase 1 additions ---

export interface DateRange {
  from: Date;
  to: Date;
}

export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
}

export interface SearchFilters {
  dateRange: DateRange;
  departureAirport?: Airport;
  region?: string;
  country?: string;
}

// --- Phase 2: Flight types ---

export interface FlightSegment {
  departure: {
    iataCode: string;
    terminal?: string;
    at: string; // ISO datetime
  };
  arrival: {
    iataCode: string;
    terminal?: string;
    at: string;
  };
  carrierCode: string;
  number: string; // flight number
  duration: string; // ISO 8601 duration e.g. "PT2H30M"
}

export interface FlightItinerary {
  duration: string;
  segments: FlightSegment[];
}

export interface FlightOffer {
  id: string;
  price: number;
  currency: string;
  outbound: FlightItinerary;
  inbound: FlightItinerary;
  stops: number; // total stops on outbound
  airline: string; // marketing carrier code
  bookingUrl?: string;
}

export interface FlightSearchResult {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  offers: FlightOffer[];
  cached: boolean;
}

// --- Phase 3: Flexible discovery types ---

export type SearchMode = "specific" | "flexible";

export type TripDuration = 7 | 10 | 14;
export type FlexibleHorizon = 1 | 3 | 6;

export interface TripWindow {
  spot: KiteSpot;
  startDate: Date;
  endDate: Date;
  windScore: number;
  avgWindSpeedKts: number;
  isInSeason: boolean;
  /** How many best-months overlap with this window */
  seasonOverlapDays: number;
  /** Cheapest flight price found (undefined if not yet fetched) */
  flightPrice?: number;
  /** Flight currency code */
  flightCurrency?: string;
  /** ROI score blending wind + flight value (0-100) */
  roiScore?: number;
  /** Human-readable value label */
  valueLabel?: ValueLabel;
}
