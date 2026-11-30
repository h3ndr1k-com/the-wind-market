// POST /api/wind-ask
// Body: {
//   message: string,
//   messages?: Array<{ role, content }>,  // prior turns (optional)
//   priorSpotIds?: string[],
//   origin?: string                       // IATA, optional
// }
// Translates a natural-language wind question into constrained filters, then
// ranks with the same forecast cache + scoring as /api/search. The model (when
// configured) only interprets intent — wind numbers always come from ranking.

import { z } from "zod";
import { guardProviderRequest, consumeProviderCall } from "@/lib/provider-budget";
import { getAllSpots } from "@/lib/spots-db";
import { resolveWindAskIntent } from "@/lib/wind-ask-intent";
import { runWindAsk } from "@/lib/wind-ask";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const Ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const BodySchema = z.object({
  message: z.string().min(1).max(4000),
  messages: z.array(MessageSchema).max(20).optional(),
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
  const apiKey = process.env.ANTHROPIC_API_KEY || null;
  const useLlm = Boolean(apiKey);

  // Only burn the AI budget when we will actually call Anthropic.
  if (useLlm) {
    const budgetError = await guardProviderRequest(request, "ai");
    if (budgetError) return budgetError;
  }

  try {
    const spots = await getAllSpots();
    const countries = [...new Set(spots.map((s) => s.country))].sort();
    const spotNameToId = new Map<string, string>();
    for (const s of spots) {
      spotNameToId.set(s.name.toLowerCase(), s.id);
    }
    const parseCtx = {
      priorSpotIds,
      priorDepart,
      priorReturn,
      priorMinWindKts,
      countries,
      spotNameToId,
    };

    if (useLlm && apiKey) {
      if (!(await consumeProviderCall("ai"))) {
        // Budget exhausted mid-flight — still answer via heuristic.
        const { intent, source } = await resolveWindAskIntent(
          message,
          parseCtx,
          { useLlm: false },
        );
        const result = await runWindAsk({ intent, spots, origin });
        return Response.json(
          {
            ...result,
            meta: { intentSource: source, llm: false, degraded: "provider_budget" },
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const { intent, source } = await resolveWindAskIntent(
      message,
      parseCtx,
      { apiKey, useLlm },
    );

    const result = await runWindAsk({ intent, spots, origin });
    return Response.json(
      {
        ...result,
        meta: { intentSource: source, llm: useLlm && source === "llm" },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.error(`[wind-ask] ${msg}`);
    return Response.json(
      {
        error: "wind_ask_failed",
        message:
          "Wind ask hit a snag. Use Find Deals above — same forecasts, structured filters.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
