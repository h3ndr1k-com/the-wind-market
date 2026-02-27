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
