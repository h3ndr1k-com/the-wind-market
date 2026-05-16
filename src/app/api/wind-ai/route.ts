// POST /api/wind-ai
// Body: { spotId: string, messages: Array<{ role: "user" | "assistant", content: string }> }
// Streams plain text back from Claude Sonnet. Server-only — the Anthropic key
// never touches the client. Follows the same rate-limit + Zod patterns as
// /api/flights/price (RATE-02, SEC-03).

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { checkAiRateLimit } from "@/lib/ai-rate-limiter";
import { getSpotBySlug, getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { buildSpotContext } from "@/lib/wind-ai-context";
import { buildSystemPrompt } from "@/lib/wind-ai-prompt";

export const runtime = "nodejs";

const MODEL = "claude-sonnet-4-6";
const MAX_TOKENS = 1024;

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const BodySchema = z.object({
  spotId: z.string().min(1).max(200),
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

  const spot = await getSpotBySlug(spotId);
  if (!spot) {
    return Response.json({ error: "spot_not_found" }, { status: 404 });
  }

  // Reuse the 30-min wind cache the rest of the app already fills.
  const forecasts = await fetchAllWindForecasts(await getAllSpots());
  const hourly = forecasts.get(spot.id) ?? [];

  const systemPrompt = buildSystemPrompt(buildSpotContext(spot, hourly));

  const client = new Anthropic({ apiKey });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const response = await client.messages.stream({
          model: MODEL,
          max_tokens: MAX_TOKENS,
          // Cache the system prompt — the spot context is stable across a chat
          // session, so follow-up turns hit cache and cost ~10%.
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
