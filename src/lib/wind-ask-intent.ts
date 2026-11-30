// NL → structured wind-search intent. Heuristic parser always works (no API
// key). Optional Claude Haiku pass when ANTHROPIC_API_KEY is set — the model
// only emits constrained JSON filters; it never supplies wind numbers.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Region } from "@/types";

export const WIND_ASK_REGIONS: Region[] = [
  "North America",
  "Caribbean",
  "Central America",
  "South America",
  "Europe",
  "Africa",
  "Middle East",
  "Asia",
  "Oceania",
];

export const WindAskIntentSchema = z.object({
  kind: z.enum(["search", "compare", "clarify"]),
  region: z
    .enum([
      "North America",
      "Caribbean",
      "Central America",
      "South America",
      "Europe",
      "Africa",
      "Middle East",
      "Asia",
      "Oceania",
    ])
    .optional()
    .nullable(),
  country: z.string().min(1).max(80).optional().nullable(),
  spotIds: z.array(z.string().min(1).max(120)).max(20).optional().nullable(),
  minWindKts: z.number().min(1).max(60).optional().nullable(),
  depart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  return: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  clarifyQuestion: z.string().min(1).max(280).optional().nullable(),
  assumptions: z.array(z.string().min(1).max(200)).max(5).optional().nullable(),
});

export type WindAskIntent = z.infer<typeof WindAskIntentSchema>;

export interface WindAskParseContext {
  /** Spot IDs from the previous turn's ranked results (for "which of these…"). */
  priorSpotIds?: string[];
  /** Date / wind floor from the previous turn — reused on shortlist compares. */
  priorDepart?: string | null;
  priorReturn?: string | null;
  priorMinWindKts?: number | null;
  /** Known country names from the catalog (lowercase → display). */
  countries?: string[];
  /** Known spot name/id hints (lowercase name → id). */
  spotNameToId?: Map<string, string>;
  /** Calendar "today" for relative dates (injectable for tests). */
  now?: Date;
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Next Monday (or today if already Monday). */
function nextWeekStart(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay(); // 0 Sun … 6 Sat
  const daysUntilMon = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
  // "Next week" usually means the coming Mon–Sun, not "this Monday if today is Mon".
  const offset = day === 1 ? 7 : daysUntilMon;
  return addDays(d, offset);
}

function thisWeekend(now: Date): { depart: string; return: string } {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay();
  const toSat = day === 6 ? 0 : (6 - day + 7) % 7;
  const sat = addDays(d, toSat);
  const sun = addDays(sat, 1);
  return { depart: ymd(sat), return: ymd(sun) };
}

function defaultWindow(now: Date): { depart: string; return: string; assumption: string } {
  const start = addDays(now, 1);
  const end = addDays(start, 6);
  return {
    depart: ymd(start),
    return: ymd(end),
    assumption: `Using the next 7 forecast days (${ymd(start)} → ${ymd(end)}).`,
  };
}

function matchRegion(text: string): Region | null {
  const lower = text.toLowerCase();
  for (const region of WIND_ASK_REGIONS) {
    if (lower.includes(region.toLowerCase())) return region;
  }
  // Common aliases
  if (/\bcarib(?:bean)?\b/.test(lower)) return "Caribbean";
  if (/\bcanaries\b|\bcanary islands\b/.test(lower)) return "Europe";
  if (/\bse asia\b|\bsoutheast asia\b/.test(lower)) return "Asia";
  if (/\baustralasia\b|\bpacific\b/.test(lower)) return "Oceania";
  return null;
}

function matchMinWind(text: string): number | null {
  const m =
    text.match(
      /(?:at\s+least|≥|>=|over|above|min(?:imum)?)\s*(\d{1,2})\s*(?:kts?|knots?)/i,
    ) ||
    text.match(/(\d{1,2})\s*(?:kts?|knots?)\s*(?:or\s+more|plus|\+)/i) ||
    text.match(/(\d{1,2})\s*(?:kts?|knots?)/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 1 || n > 60) return null;
  return n;
}

function matchCountry(text: string, countries: string[]): string | null {
  const lower = text.toLowerCase();
  // Longer names first so "Dominican Republic" beats "Dominica" substrings incorrectly —
  // we require word-ish boundaries via includes on spaced lowercased names.
  const sorted = [...countries].sort((a, b) => b.length - a.length);
  for (const c of sorted) {
    if (lower.includes(c.toLowerCase())) return c;
  }
  return null;
}

function matchSpotsInText(
  text: string,
  spotNameToId: Map<string, string> | undefined,
  priorSpotIds: string[] | undefined,
): string[] {
  const found = new Set<string>();
  if (spotNameToId) {
    const lower = text.toLowerCase();
    for (const [name, id] of spotNameToId) {
      if (name.length < 3) continue;
      if (lower.includes(name)) found.add(id);
    }
  }
  if (
    priorSpotIds?.length &&
    /\b(these|those|them|this list|the list|above|previous)\b/i.test(text)
  ) {
    for (const id of priorSpotIds) found.add(id);
  }
  return [...found];
}

/**
 * Deterministic intent parser — used as primary path when the LLM is off,
 * and as fallback when the LLM returns invalid JSON.
 */
export function parseWindAskIntentHeuristic(
  question: string,
  ctx: WindAskParseContext = {},
): WindAskIntent {
  const now = ctx.now ?? new Date();
  const text = question.trim();
  const assumptions: string[] = [];

  if (!text) {
    return {
      kind: "clarify",
      clarifyQuestion:
        "What are you looking for — a region (e.g. Caribbean), a wind floor (e.g. 18 knots), or a date window?",
    };
  }

  const region = matchRegion(text);
  const country = matchCountry(text, ctx.countries ?? []);
  const minWindKts = matchMinWind(text);
  const namedSpots = matchSpotsInText(text, ctx.spotNameToId, ctx.priorSpotIds);

  const compareAsk =
    /\b(which|best|compare|among|of these|of those)\b/i.test(text) &&
    (namedSpots.length >= 2 || (ctx.priorSpotIds?.length ?? 0) >= 2);

  let depart: string | null = null;
  let ret: string | null = null;
  let datesFromText = false;

  if (/\bnext\s+week\b/i.test(text)) {
    const start = nextWeekStart(now);
    depart = ymd(start);
    ret = ymd(addDays(start, 6));
    datesFromText = true;
    assumptions.push(`Interpreted “next week” as ${depart} → ${ret}.`);
  } else if (/\bthis\s+weekend\b/i.test(text)) {
    const w = thisWeekend(now);
    depart = w.depart;
    ret = w.return;
    datesFromText = true;
    assumptions.push(`Interpreted “this weekend” as ${depart} → ${ret}.`);
  } else if (/\bnext\s+(\d{1,2})\s+days?\b/i.test(text)) {
    const m = text.match(/\bnext\s+(\d{1,2})\s+days?\b/i)!;
    const n = Math.min(14, Math.max(1, Number(m[1])));
    const start = addDays(now, 1);
    depart = ymd(start);
    ret = ymd(addDays(start, n - 1));
    datesFromText = true;
    assumptions.push(`Using the next ${n} days (${depart} → ${ret}).`);
  }

  if (compareAsk) {
    const spotIds =
      namedSpots.length >= 2 ? namedSpots : (ctx.priorSpotIds ?? []).slice(0, 10);
    if (spotIds.length < 2) {
      return {
        kind: "clarify",
        clarifyQuestion:
          "Which spots should I compare? Name them, or ask a search first so I have a shortlist.",
      };
    }
    // Reuse the prior search window / wind floor unless this turn overrides them.
    // Otherwise “which of these is best?” silently re-ranks a new default week.
    if (!datesFromText && ctx.priorDepart && ctx.priorReturn) {
      depart = ctx.priorDepart;
      ret = ctx.priorReturn;
      assumptions.push(`Comparing on the previous window (${depart} → ${ret}).`);
    } else if (!datesFromText) {
      const def = defaultWindow(now);
      depart = def.depart;
      ret = def.return;
      assumptions.push(def.assumption);
    }
    const compareMin =
      minWindKts ??
      (ctx.priorMinWindKts != null ? ctx.priorMinWindKts : null);
    if (minWindKts == null && ctx.priorMinWindKts != null) {
      assumptions.push(`Keeping the previous ≥${ctx.priorMinWindKts} kts floor.`);
    }
    return {
      kind: "compare",
      spotIds,
      minWindKts: compareMin,
      depart,
      return: ret,
      assumptions,
    };
  }

  if (!depart || !ret) {
    const def = defaultWindow(now);
    depart = def.depart;
    ret = def.return;
    assumptions.push(def.assumption);
  }

  // Too vague: no place, no wind floor, and no compare cue.
  if (!region && !country && namedSpots.length === 0 && minWindKts == null) {
    if (!/\b(wind|kite|spot|where|windy|forecast)\b/i.test(text)) {
      return {
        kind: "clarify",
        clarifyQuestion:
          "Try something like “Where looks windy in the Caribbean next week?” or “Show spots with at least 18 knots.”",
      };
    }
    assumptions.push("Searching worldwide (no region specified).");
  }

  return {
    kind: "search",
    region: region ?? null,
    country: country ?? null,
    spotIds: namedSpots.length ? namedSpots : null,
    minWindKts: minWindKts ?? null,
    depart,
    return: ret,
    assumptions,
  };
}

const INTENT_SYSTEM = `You extract structured wind-search filters for The Wind Market.
Return ONLY a JSON object matching this schema (no markdown):
{
  "kind": "search" | "compare" | "clarify",
  "region": one of ${JSON.stringify(WIND_ASK_REGIONS)} or null,
  "country": string or null,
  "spotIds": string[] or null,
  "minWindKts": number 1-60 or null,
  "depart": "YYYY-MM-DD" or null,
  "return": "YYYY-MM-DD" or null,
  "clarifyQuestion": string or null,
  "assumptions": string[] or null
}
Rules:
- Never invent wind speeds or forecast values — only filters.
- Prefer kind=search for place/date/wind questions.
- Prefer kind=compare when the user asks which of a shortlist is best; use priorSpotIds when they say "these".
- Prefer kind=clarify with ONE short question when the ask is ambiguous and you cannot assume.
- Dates must be within ~14 days of today when the user is asking about live forecast windows.
- If the user says "next week", set Mon–Sun of the coming week and note it in assumptions.
- Valid regions only; do not invent country or spot ids that were not listed.`;

/**
 * Optional LLM intent extraction. Returns null on any failure so callers
 * fall back to the heuristic parser.
 */
export async function parseWindAskIntentWithLlm(
  question: string,
  ctx: WindAskParseContext,
  apiKey: string,
): Promise<WindAskIntent | null> {
  try {
    const client = new Anthropic({ apiKey, maxRetries: 0 });
    const now = ctx.now ?? new Date();
    const userPayload = {
      today: ymd(now),
      question,
      priorSpotIds: ctx.priorSpotIds ?? [],
      sampleCountries: (ctx.countries ?? []).slice(0, 80),
    };
    const response = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      system: INTENT_SYSTEM,
      messages: [
        {
          role: "user",
          content: JSON.stringify(userPayload),
        },
      ],
    });
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const raw = JSON.parse(jsonMatch[0]) as unknown;
    const parsed = WindAskIntentSchema.safeParse(raw);
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export async function resolveWindAskIntent(
  question: string,
  ctx: WindAskParseContext,
  options: { apiKey?: string | null; useLlm?: boolean } = {},
): Promise<{ intent: WindAskIntent; source: "llm" | "heuristic" }> {
  const heuristic = parseWindAskIntentHeuristic(question, ctx);
  if (options.useLlm === false || !options.apiKey) {
    return { intent: heuristic, source: "heuristic" };
  }
  // Skip LLM cost when the ask is an unambiguous clarify.
  if (heuristic.kind === "clarify" && !question.trim()) {
    return { intent: heuristic, source: "heuristic" };
  }
  const llm = await parseWindAskIntentWithLlm(question, ctx, options.apiKey);
  if (!llm) return { intent: heuristic, source: "heuristic" };
  // Fill missing date window from heuristic defaults so ranking always has a window.
  if (llm.kind !== "clarify") {
    const filled = { ...llm };
    if (!filled.depart || !filled.return) {
      filled.depart = heuristic.depart ?? filled.depart;
      filled.return = heuristic.return ?? filled.return;
      const assumptions = [...(filled.assumptions ?? [])];
      for (const a of heuristic.assumptions ?? []) {
        if (!assumptions.includes(a)) assumptions.push(a);
      }
      filled.assumptions = assumptions;
    }
    return { intent: filled, source: "llm" };
  }
  return { intent: llm, source: "llm" };
}
