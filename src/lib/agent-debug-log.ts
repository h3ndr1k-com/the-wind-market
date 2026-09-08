/**
 * Temporary debug-mode logger for /deals pricing investigation (client-safe).
 * Posts to ingest + /api/_agent_debug (server writes NDJSON files).
 */
export type AgentDebugPayload = {
  hypothesisId: string;
  location: string;
  message: string;
  data?: Record<string, unknown>;
  runId?: string;
};

const INGEST = "http://127.0.0.1:7242/ingest/deals-price-refresh";

/** Browser / isomorphic: never touch fs (breaks client webpack). */
export function agentDebugLog(payload: AgentDebugPayload): void {
  const body = JSON.stringify({
    ...payload,
    data: payload.data ?? {},
    timestamp: Date.now(),
    sessionId: "deals-price-refresh",
  });
  // #region agent log
  if (typeof window !== "undefined") {
    fetch(INGEST, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Debug-Session-Id": "deals-price-refresh",
      },
      body,
    }).catch(() => {});
    fetch("/api/agent-debug", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }).catch(() => {});
  }
  // #endregion
}
