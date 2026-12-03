// POST /api/wind-ai
// Body: { spotId?: string, messages: Array<{ role: "user" | "assistant", content: string }> }
// Two modes:
//   - spotId provided → grounded answers for that spot's live forecast
//   - spotId absent    → general catalog mode (no live forecast)
// Streams plain text back from the configured AI provider (free Google Gemini
// or OpenRouter by default; Anthropic opt-in). Server-only.

import { z } from "zod";
import { streamAiResponse, detectAiProvider } from "@/lib/ai-provider";
import { guardProviderRequest, consumeProviderCall } from "@/lib/provider-budget";
import { getSpotBySlug, getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts, getForecastCacheAgeMin } from "@/lib/wind-api";
import { buildSpotContext } from "@/lib/wind-ai-context";
import { buildSystemPrompt, buildGeneralSystemPrompt } from "@/lib/wind-ai-prompt";

export const runtime = "nodejs";

const MAX_TOKENS = 1024;

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const BodySchema = z.object({
  spotId: z.string().min(1).max(200).optional().nullable(),
  messages: z.array(MessageSchema).min(1).max(30),
});

export async function POST(request: Request): Promise<Response> {
  if (!detectAiProvider()) {
    return Response.json({ error: "ai_unconfigured" }, { status: 503 });
  }

  const budgetError = await guardProviderRequest(request, "ai");
  if (budgetError) return budgetError;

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

  const { spotId, messages } = parsed.data;

  let systemPrompt: string;
  if (spotId) {
    const spot = await getSpotBySlug(spotId);
    if (!spot) {
      return Response.json({ error: "spot_not_found" }, { status: 404 });
    }
    const forecasts = await fetchAllWindForecasts([spot]);
    const hourly = forecasts.get(spot.id) ?? [];
    const cacheAgeMin = getForecastCacheAgeMin([spot]);
    systemPrompt = buildSystemPrompt(buildSpotContext(spot, hourly), { cacheAgeMin });
  } else {
    const allSpots = await getAllSpots();
    systemPrompt = buildGeneralSystemPrompt(allSpots);
  }

  if (!(await consumeProviderCall("ai"))) {
    return Response.json({ error: "provider_budget_unavailable" }, { status: 503 });
  }

  const stream = await streamAiResponse({
    systemPrompt,
    messages,
    maxTokens: MAX_TOKENS,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
