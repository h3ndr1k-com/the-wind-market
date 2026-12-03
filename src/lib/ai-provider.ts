// Unified streaming text provider for Wind AI. Picks a free model first;
// Anthropic stays available as an opt-in fallback. All keys stay server-side.

import Anthropic from "@anthropic-ai/sdk";

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export type AiProviderName = "google" | "openrouter" | "anthropic";

interface ProviderConfig {
  name: AiProviderName;
  model: string;
  key: string;
}

function pickProvider(): ProviderConfig | null {
  const provider = process.env.AI_PROVIDER?.toLowerCase();

  // Default to Google Gemini (free tier) when its key is present.
  if (provider === "google" || (!provider && process.env.GOOGLE_API_KEY)) {
    return {
      name: "google",
      model: process.env.GOOGLE_MODEL || "gemini-2.5-flash-preview-05-20",
      key: process.env.GOOGLE_API_KEY || "",
    };
  }

  // OpenRouter free model fallback.
  if (provider === "openrouter" || (!provider && process.env.OPENROUTER_API_KEY)) {
    return {
      name: "openrouter",
      model:
        process.env.OPENROUTER_MODEL ||
        "meta-llama/llama-3.1-8b-instruct:free",
      key: process.env.OPENROUTER_API_KEY || "",
    };
  }

  // Legacy Anthropic path — explicitly opt-in via AI_PROVIDER=anthropic, or
  // when it is the only key configured.
  if (provider === "anthropic" || (!provider && process.env.ANTHROPIC_API_KEY)) {
    return {
      name: "anthropic",
      model: process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001",
      key: process.env.ANTHROPIC_API_KEY || "",
    };
  }

  return null;
}

export function detectAiProvider(): AiProviderName | null {
  return pickProvider()?.name ?? null;
}

export function isPaidAiProvider(): boolean {
  // Anthropic is the only paid-tier provider supported here. Google Gemini
  // and OpenRouter free models burn no billable tokens.
  const p = detectAiProvider();
  if (p === "anthropic") return true;
  if (p === "google" || p === "openrouter") return false;
  // Legacy fallback: behave as paid when the only configured key is Anthropic.
  return !!process.env.ANTHROPIC_API_KEY &&
    !process.env.GOOGLE_API_KEY &&
    !process.env.OPENROUTER_API_KEY;
}

export interface StreamAiOptions {
  systemPrompt: string;
  messages: AiMessage[];
  maxTokens?: number;
}

export async function streamAiResponse({
  systemPrompt,
  messages,
  maxTokens = 1024,
}: StreamAiOptions): Promise<ReadableStream<Uint8Array>> {
  const provider = pickProvider();
  if (!provider) {
    throw new Error("No AI provider configured");
  }

  if (provider.name === "anthropic") {
    return streamAnthropic(provider.model, provider.key, systemPrompt, messages, maxTokens);
  }

  if (provider.name === "google") {
    return streamGoogle(provider.model, provider.key, systemPrompt, messages, maxTokens);
  }

  return streamOpenRouter(provider.model, provider.key, systemPrompt, messages, maxTokens);
}

function streamAnthropic(
  model: string,
  apiKey: string,
  systemPrompt: string,
  messages: AiMessage[],
  maxTokens: number,
): ReadableStream<Uint8Array> {
  const client = new Anthropic({ apiKey, maxRetries: 0 });
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      try {
        const response = await client.messages.stream({
          model,
          max_tokens: maxTokens,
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
        console.error("[ai-provider:anthropic]", err);
        controller.enqueue(encoder.encode("\n\n[Wind AI is temporarily unavailable.]"));
        controller.close();
      }
    },
  });
}

function streamGoogle(
  model: string,
  apiKey: string,
  systemPrompt: string,
  messages: AiMessage[],
  maxTokens: number,
): ReadableStream<Uint8Array> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              role: "system",
              parts: [{ text: systemPrompt }],
            },
            contents: messages.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
            generationConfig: { maxOutputTokens: maxTokens },
          }),
        });

        if (!res.ok || !res.body) {
          const body = await res.text().catch(() => "");
          console.error("[ai-provider:google]", res.status, body.slice(0, 200));
          controller.enqueue(
            encoder.encode("\n\n[Wind AI is temporarily unavailable.]"),
          );
          controller.close();
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const data = line.replace(/^data:\s*/, "").trim();
            if (!data || data === "[DONE]") continue;
            try {
              const parsed = JSON.parse(data) as unknown;
              const candidates = (parsed as { candidates?: unknown[] }).candidates;
              if (!Array.isArray(candidates)) continue;
              for (const candidate of candidates) {
                const content = (candidate as { content?: { parts?: { text?: string }[] } }).content;
                const text = content?.parts?.[0]?.text;
                if (text) controller.enqueue(encoder.encode(text));
              }
            } catch {
              // Ignore malformed SSE chunks.
            }
          }
        }
        controller.close();
      } catch (err) {
        console.error("[ai-provider:google]", err);
        controller.enqueue(encoder.encode("\n\n[Wind AI is temporarily unavailable.]"));
        controller.close();
      }
    },
  });
}

function streamOpenRouter(
  model: string,
  apiKey: string,
  systemPrompt: string,
  messages: AiMessage[],
  maxTokens: number,
): ReadableStream<Uint8Array> {
  const endpoint = "https://openrouter.ai/api/v1/chat/completions";
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://www.thewindmarket.com",
            "X-Title": "The Wind Market",
          },
          body: JSON.stringify({
            model,
            stream: true,
            messages: [
              { role: "system", content: systemPrompt },
              ...messages.map((m) => ({
                role: m.role,
                content: m.content,
              })),
            ],
            max_tokens: maxTokens,
          }),
        });

        if (!res.ok || !res.body) {
          const body = await res.text().catch(() => "");
          console.error("[ai-provider:openrouter]", res.status, body.slice(0, 200));
          controller.enqueue(
            encoder.encode("\n\n[Wind AI is temporarily unavailable.]"),
          );
          controller.close();
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const data = line.replace(/^data:\s*/, "").trim();
            if (!data || data === "[DONE]") continue;
            try {
              const parsed = JSON.parse(data) as unknown;
              const choices = (parsed as { choices?: unknown[] }).choices;
              if (!Array.isArray(choices)) continue;
              for (const choice of choices) {
                const delta = (choice as { delta?: { content?: string } }).delta;
                if (delta?.content) controller.enqueue(encoder.encode(delta.content));
              }
            } catch {
              // Ignore malformed SSE chunks.
            }
          }
        }
        controller.close();
      } catch (err) {
        console.error("[ai-provider:openrouter]", err);
        controller.enqueue(encoder.encode("\n\n[Wind AI is temporarily unavailable.]"));
        controller.close();
      }
    },
  });
}
