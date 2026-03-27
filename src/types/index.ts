export type WaterCondition = "flat" | "wave" | "chop";
export type SkillLevel = "beginner" | "intermediate" | "advanced";

export interface KiteLocation {
  slug: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  nearestAirport: string;
  description: string;
  bestMonths: number[];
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
  description: string;
}

export interface HourlyWind {
  time: string;
  windSpeedKts: number;
  windDirectionDeg: number;
  gustSpeedKts: number;
  temperatureC?: number;
  precipitationMm?: number;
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
    temperature_2m?: number[];
    precipitation?: number[];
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

export interface RankedLocation {
  location: KiteLocation;
  bestSpot: RankedSpot;
  spotCount: number;
  avgWindSpeedKts: number;
  compositeScore: number;
}

export interface MockHotel {
  id: string;
  locationSlug: string;
  name: string;
  distanceToSpotKm: number;
  pricePerNightUsd: number;
  priceRange: "$" | "$$" | "$$$";
  rating: number;
  reviewCount: number;
  amenities: string[];
  bookingUrl: string;
}

export interface TripSearch {
  departDate: Date;
  returnDate: Date;
}


// --- Community Types ---

export interface CommunityUser {
  id: string;
  name: string;
  skillLevel: SkillLevel;
  homeBase: string;
  spotsVisited: string[];
  sessionsCount: number;
  memberSince: string;
  bio: string;
}

export interface SpotReview {
  id: string;
  spotId: string;
  userId: string;
  rating: number;
  windConditions: {
    avgWindKts: number;
    direction: string;
    gusty: boolean;
  };
  waterCondition: WaterCondition;
  visitDate: string;
  title: string;
  body: string;
  helpful: number;
  createdAt: string;
}

export type ActivityType = "review" | "check_in" | "trip_planned";

export interface ActivityFeedItem {
  id: string;
  type: ActivityType;
  userId: string;
  spotId: string;
  timestamp: string;
  reviewId?: string;
  message?: string;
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
