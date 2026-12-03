// POST /api/wind-ask
// Body: {
//   message: string,
//   priorSpotIds?: string[],
//   origin?: string                       // IATA, optional
// }
// Translates a natural-language wind question into constrained filters, then
// ranks with the same forecast cache + scoring as /api/search. No LLM call is
// made here — intent is parsed heuristically and all wind numbers come from
// the ranking engine.

import { z } from "zod";
import { guardProviderRequest } from "@/lib/provider-budget";
import { getAllSpots } from "@/lib/spots-db";
import { parseWindAskIntentHeuristic } from "@/lib/wind-ask-intent";
import { runWindAsk } from "@/lib/wind-ask";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const BodySchema = z.object({
  message: z.string().min(1).max(4000),
  priorSpotIds: z.array(z.string().min(1).max(120)).max(20).optional(),
  priorDepart: Ymd.optional().nullable(),
  priorReturn: Ymd.optional().nullable(),
  priorMinWindKts: z.number().min(1).max(60).optional().nullable(),
  origin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional()
    .nullable(),
});

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const {
    message,
    priorSpotIds,
    priorDepart,
    priorReturn,
    priorMinWindKts,
    origin,
  } = parsed.data;

  // Rate-limit the public endpoint even though it does not call a paid
  // provider — it still ranks over the forecast cache.
  const budgetError = await guardProviderRequest(request, "ai");
  if (budgetError) return budgetError;

  try {
    const spots = await getAllSpots();
    const countries = [...new Set(spots.map((s) => s.country))].sort();
    const spotNameToId = new Map<string, string>();
    for (const s of spots) {
      spotNameToId.set(s.name.toLowerCase(), s.id);
    }

    const intent = parseWindAskIntentHeuristic(message, {
      priorSpotIds,
      priorDepart,
      priorReturn,
      priorMinWindKts,
      countries,
      spotNameToId,
    });

    const result = await runWindAsk({ intent, spots, origin });
    return Response.json(
      { ...result, meta: { intentSource: "heuristic", llm: false } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.error(`[wind-ask] ${msg}`);
    return Response.json(
      {
        error: "wind_ask_failed",
        message:
          "Wind AI hit a snag. Use Find Deals above — same forecasts, structured filters.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
