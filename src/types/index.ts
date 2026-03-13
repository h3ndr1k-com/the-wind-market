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

export interface MockFlight {
  id: string;
  airline: string;
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  stops: number;
  priceUsd: number;
  bookingUrl: string;
}

export interface MockHotel {
  id: string;
  spotId: string;
  name: string;
  distanceToSpotKm: number;
  pricePerNightUsd: number;
  priceRange: "$" | "$$" | "$$$";
  rating: number;
  reviewCount: number;
  amenities: string[];
  bookingUrl: string;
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
