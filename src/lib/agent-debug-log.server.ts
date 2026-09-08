/**
 * Server-only NDJSON writer for debug instrumentation.
 * Do not import from client components.
 */
import { appendFileSync } from "fs";
import type { AgentDebugPayload } from "@/lib/agent-debug-log";

const LOG_PATHS = ["/opt/cursor/logs/debug.log", "/tmp/cursor-debug.log"] as const;

export function agentDebugLogServer(payload: AgentDebugPayload): void {
  const line =
    JSON.stringify({
      ...payload,
      data: payload.data ?? {},
      timestamp: Date.now(),
      sessionId: "deals-price-refresh",
    }) + "\n";
  for (const p of LOG_PATHS) {
    try {
      appendFileSync(p, line);
    } catch {
      /* ignore */
    }
  }
}
