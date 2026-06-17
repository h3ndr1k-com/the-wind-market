// POST /api/wind-ai
// Body: { spotId?: string, messages: Array<{ role: "user" | "assistant", content: string }> }
// Two modes:
//   - spotId provided → grounded answers for that spot's live forecast
//   - spotId absent    → general catalog mode (no live forecast)
// Streams plain text back from Claude Haiku 4.5. Server-only — the Anthropic
// key never touches the client. Same rate-limit + Zod patterns as
// /api/flights/price (RATE-02, SEC-03).

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { checkAiRateLimit } from "@/lib/ai-rate-limiter";
import { getSpotBySlug, getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts, getForecastCacheAgeMin } from "@/lib/wind-api";
import { buildSpotContext } from "@/lib/wind-ai-context";
import { buildSystemPrompt, buildGeneralSystemPrompt } from "@/lib/wind-ai-prompt";

export const runtime = "nodejs";

// Haiku 4.5: grounded factual Q&A doesn't need Sonnet's reasoning headroom;
// Haiku is ~4× cheaper and faster-to-first-token, which matters for streaming.
const MODEL = "claude-haiku-4-5-20251001";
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
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "ai_unconfigured" }, { status: 503 });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  const rate = checkAiRateLimit(ip);
  if (!rate.allowed) {
    return Response.json(
      {
        error: "rate_limited",
        reason: rate.reason,
        retryAfter: rate.retryAfter,
        limit: rate.limit,
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 60) } }
    );
  }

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
      { status: 400 }
    );
  }

  const { spotId, messages } = parsed.data;

  // Branch on spotId: spot mode (grounded) vs general mode (catalog only).
  let systemPrompt: string;
  if (spotId) {
    const spot = await getSpotBySlug(spotId);
    if (!spot) {
      return Response.json({ error: "spot_not_found" }, { status: 404 });
    }
    // Only this spot's forecast is used — fetch for [spot], not the full
    // catalog. On a cache miss the old code fanned out to every spot.
    const forecasts = await fetchAllWindForecasts([spot]);
    const hourly = forecasts.get(spot.id) ?? [];
    const cacheAgeMin = getForecastCacheAgeMin([spot]);
    systemPrompt = buildSystemPrompt(buildSpotContext(spot, hourly), { cacheAgeMin });
  } else {
    const allSpots = await getAllSpots();
    systemPrompt = buildGeneralSystemPrompt(allSpots);
  }

  const client = new Anthropic({ apiKey });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const response = await client.messages.stream({
          model: MODEL,
          max_tokens: MAX_TOKENS,
          // Cache the system prompt — context is stable across a chat
          // session, so follow-up turns hit cache at ~10% of the input cost.
          // In general mode the cached blob is the full catalog (~big);
          // in spot mode it's the spot + forecast (small but still worth it).
          system: [
            { type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } },
          ],
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
        });

        for await (const event of response) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        controller.close();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "unknown";
        console.error(`[wind-ai] ${msg}`);
        controller.enqueue(encoder.encode("\n\n[Wind AI is temporarily unavailable.]"));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
