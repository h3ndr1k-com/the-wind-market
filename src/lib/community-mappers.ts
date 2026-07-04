import type {
  CompassDirection,
  Conversation,
  ConversationStatus,
  Message,
  PublicProfile,
  Review,
  SkillLevel,
  Trip,
  TripVisibility,
  WaterCondition,
} from "@/types";

interface PublicProfileRow {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  skill_level: string | null;
  home_base: string | null;
  bio: string | null;
}

interface TripRow {
  id: string;
  user_id: string;
  spot_id: string;
  destination_id: string | null;
  date_start: string;
  date_end: string;
  visibility: string;
  note: string | null;
  created_at: string;
  public_profiles?: PublicProfileRow | PublicProfileRow[] | null;
}

interface ReviewRow {
  id: string;
  user_id: string;
  spot_id: string;
  rating: number;
  visit_date: string;
  title: string;
  body: string;
  avg_wind_kts: number | string | null;
  wind_direction: string | null;
  gusty: boolean | null;
  water_condition: string | null;
  helpful_count: number;
  reported: boolean;
  created_at: string;
  public_profiles?: PublicProfileRow | PublicProfileRow[] | null;
}

export function pickProfile(
  raw: PublicProfileRow | PublicProfileRow[] | null | undefined,
): PublicProfile | undefined {
  if (!raw) return undefined;
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row) return undefined;
  return {
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    skillLevel: (row.skill_level as SkillLevel | null) ?? null,
    homeBase: row.home_base,
    bio: row.bio,
  };
}

export function tripFromRow(row: TripRow): Trip {
  return {
    id: row.id,
    userId: row.user_id,
    spotId: row.spot_id,
    destinationId: row.destination_id,
    dateStart: row.date_start,
    dateEnd: row.date_end,
    visibility: row.visibility as TripVisibility,
    note: row.note,
    createdAt: row.created_at,
    profile: pickProfile(row.public_profiles),
  };
}

export interface ConversationRow {
  id: string;
  user_a: string;
  user_b: string;
  initiated_by: string;
  status: string;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_sender_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export function conversationFromRow(row: ConversationRow): Conversation {
  return {
    id: row.id,
    userA: row.user_a,
    userB: row.user_b,
    initiatedBy: row.initiated_by,
    status: row.status as ConversationStatus,
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview,
    lastMessageSenderId: row.last_message_sender_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function messageFromRow(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    body: row.body,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export function reviewFromRow(row: ReviewRow): Review {
  return {
    id: row.id,
    userId: row.user_id,
    spotId: row.spot_id,
    rating: row.rating,
    visitDate: row.visit_date,
    title: row.title,
    body: row.body,
    avgWindKts:
      row.avg_wind_kts == null ? null : typeof row.avg_wind_kts === "string"
        ? parseFloat(row.avg_wind_kts)
        : row.avg_wind_kts,
    windDirection: (row.wind_direction as CompassDirection | null) ?? null,
    gusty: row.gusty,
    waterCondition: (row.water_condition as WaterCondition | null) ?? null,
    helpfulCount: row.helpful_count,
    reported: row.reported,
    createdAt: row.created_at,
    profile: pickProfile(row.public_profiles),
  };
}
