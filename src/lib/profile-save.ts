// Allowlist + validation for POST /api/profile/save.
// Identity columns (user_id, email) are always taken from the session.
// Unknown keys, server-managed timestamps, and oversized nested payloads
// are dropped or rejected — never spread into a service-role upsert.

const MAX_NAME = 80;
const MAX_BIO = 2000;
const MAX_HOME_BASE = 120;
const MAX_PHONE = 32;
const MAX_AIRPORT = 3;
const MAX_JSON_BYTES = 16 * 1024;
const MAX_ARRAY_ITEMS = 200;

const SPORTS = new Set(["kite", "wing", "windsurf"]);
const SKILL = new Set(["beginner", "intermediate", "advanced"]);
const WIND_UNITS = new Set(["knots", "mph", "ms"]);

export const PROFILE_WRITABLE_COLUMNS = [
  "display_name",
  "bio",
  "home_base",
  "phone",
  "avatar_url",
  "home_airport",
  "sport",
  "skill_level",
  "weight_kg",
  "currency",
  "wind_speed_unit",
  "notifications",
  "favorite_spots",
  "gear",
  "completed_at",
] as const;

export type ProfileWritableColumn = (typeof PROFILE_WRITABLE_COLUMNS)[number];

export type ProfileSaveOk = {
  ok: true;
  row: Record<string, unknown>;
  avatarDataUrl: string | null;
};

export type ProfileSaveFail = {
  ok: false;
  status: 400;
  error: string;
};

function asTrimmedString(value: unknown, max: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > max) return undefined;
  return trimmed;
}

function jsonSizeOk(value: unknown): boolean {
  try {
    return Buffer.byteLength(JSON.stringify(value), "utf8") <= MAX_JSON_BYTES;
  } catch {
    return false;
  }
}

function isIsoTimestamp(value: string): boolean {
  if (value.length > 40) return false;
  const t = Date.parse(value);
  return Number.isFinite(t);
}

/** Only accept public URLs from this project's avatars Storage bucket. */
export function isAllowedAvatarUrl(url: string): boolean {
  if (url.length > 2048 || url.startsWith("data:")) return false;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/avatars/`;
  return url.startsWith(prefix);
}

export function sanitizeProfileSaveBody(
  body: Record<string, unknown>,
  user: { id: string; email?: string | null },
): ProfileSaveOk | ProfileSaveFail {
  const avatarDataUrl =
    typeof body.avatar_data_url === "string" ? body.avatar_data_url : null;

  const row: Record<string, unknown> = {
    user_id: user.id,
    email: user.email ?? "",
  };

  if ("display_name" in body) {
    const v = asTrimmedString(body.display_name, MAX_NAME);
    if (v === undefined) {
      return { ok: false, status: 400, error: "invalid_display_name" };
    }
    row.display_name = v || null;
  }

  if ("bio" in body) {
    const v = asTrimmedString(body.bio, MAX_BIO);
    if (v === undefined) {
      return { ok: false, status: 400, error: "invalid_bio" };
    }
    row.bio = v || null;
  }

  if ("home_base" in body) {
    const v = asTrimmedString(body.home_base, MAX_HOME_BASE);
    if (v === undefined) {
      return { ok: false, status: 400, error: "invalid_home_base" };
    }
    row.home_base = v || null;
  }

  if ("phone" in body) {
    const v = asTrimmedString(body.phone, MAX_PHONE);
    if (v === undefined) {
      return { ok: false, status: 400, error: "invalid_phone" };
    }
    row.phone = v || null;
  }

  if ("avatar_url" in body) {
    if (body.avatar_url === null || body.avatar_url === "") {
      row.avatar_url = null;
    } else if (
      typeof body.avatar_url === "string" &&
      isAllowedAvatarUrl(body.avatar_url)
    ) {
      row.avatar_url = body.avatar_url;
    } else if (typeof body.avatar_url === "string" && body.avatar_url.startsWith("data:")) {
      // data: URLs belong in avatar_data_url (uploaded to Storage), never the column.
    } else {
      return { ok: false, status: 400, error: "invalid_avatar_url" };
    }
  }

  if ("home_airport" in body) {
    if (body.home_airport === null || body.home_airport === "") {
      row.home_airport = null;
    } else if (
      typeof body.home_airport === "string" &&
      /^[A-Za-z]{3}$/.test(body.home_airport) &&
      body.home_airport.length <= MAX_AIRPORT
    ) {
      row.home_airport = body.home_airport.toUpperCase();
    } else {
      return { ok: false, status: 400, error: "invalid_home_airport" };
    }
  }

  if ("sport" in body) {
    if (body.sport === null || body.sport === "") {
      row.sport = null;
    } else if (typeof body.sport === "string" && SPORTS.has(body.sport)) {
      row.sport = body.sport;
    } else {
      return { ok: false, status: 400, error: "invalid_sport" };
    }
  }

  if ("skill_level" in body) {
    if (body.skill_level === null || body.skill_level === "") {
      row.skill_level = null;
    } else if (typeof body.skill_level === "string" && SKILL.has(body.skill_level)) {
      row.skill_level = body.skill_level;
    } else {
      return { ok: false, status: 400, error: "invalid_skill_level" };
    }
  }

  if ("weight_kg" in body) {
    if (body.weight_kg === null) {
      row.weight_kg = null;
    } else if (
      typeof body.weight_kg === "number" &&
      Number.isFinite(body.weight_kg) &&
      body.weight_kg >= 0 &&
      body.weight_kg <= 400
    ) {
      row.weight_kg = body.weight_kg;
    } else {
      return { ok: false, status: 400, error: "invalid_weight_kg" };
    }
  }

  if ("currency" in body) {
    if (body.currency === null || body.currency === "") {
      row.currency = null;
    } else if (
      typeof body.currency === "string" &&
      /^[A-Za-z]{3}$/.test(body.currency)
    ) {
      row.currency = body.currency.toUpperCase();
    } else {
      return { ok: false, status: 400, error: "invalid_currency" };
    }
  }

  if ("wind_speed_unit" in body) {
    if (typeof body.wind_speed_unit === "string" && WIND_UNITS.has(body.wind_speed_unit)) {
      row.wind_speed_unit = body.wind_speed_unit;
    } else {
      return { ok: false, status: 400, error: "invalid_wind_speed_unit" };
    }
  }

  if ("notifications" in body) {
    if (
      body.notifications === null ||
      typeof body.notifications !== "object" ||
      Array.isArray(body.notifications) ||
      !jsonSizeOk(body.notifications)
    ) {
      return { ok: false, status: 400, error: "invalid_notifications" };
    }
    row.notifications = body.notifications;
  }

  if ("favorite_spots" in body) {
    if (
      !Array.isArray(body.favorite_spots) ||
      body.favorite_spots.length > MAX_ARRAY_ITEMS ||
      !jsonSizeOk(body.favorite_spots)
    ) {
      return { ok: false, status: 400, error: "invalid_favorite_spots" };
    }
    row.favorite_spots = body.favorite_spots;
  }

  if ("gear" in body) {
    if (
      !Array.isArray(body.gear) ||
      body.gear.length > MAX_ARRAY_ITEMS ||
      !jsonSizeOk(body.gear)
    ) {
      return { ok: false, status: 400, error: "invalid_gear" };
    }
    row.gear = body.gear;
  }

  if ("completed_at" in body) {
    if (body.completed_at === null) {
      row.completed_at = null;
    } else if (typeof body.completed_at === "string" && isIsoTimestamp(body.completed_at)) {
      row.completed_at = body.completed_at;
    } else {
      return { ok: false, status: 400, error: "invalid_completed_at" };
    }
  }

  return { ok: true, row, avatarDataUrl };
}
