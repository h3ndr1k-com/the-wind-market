/**
 * Temporary debug-mode logger for /deals pricing investigation.
 * Client → ingest + /api/_agent_debug; server → NDJSON files.
 */
export type AgentDebugPayload = {
  hypothesisId: string;
  location: string;
  message: string;
  data?: Record<string, unknown>;
  runId?: string;
};

const INGEST = "http://127.0.0.1:7242/ingest/deals-price-refresh";
const LOG_PATHS = ["/opt/cursor/logs/debug.log", "/tmp/cursor-debug.log"] as const;

function lineFor(payload: AgentDebugPayload): string {
  return (
    JSON.stringify({
      ...payload,
      data: payload.data ?? {},
      timestamp: Date.now(),
      sessionId: "deals-price-refresh",
    }) + "\n"
  );
}

/** Server-only file append (safe to call from API routes / Node). */
export function agentDebugLogServer(payload: AgentDebugPayload): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require("fs") as typeof import("fs");
    const line = lineFor(payload);
    for (const p of LOG_PATHS) {
      try {
        fs.appendFileSync(p, line);
      } catch {
        /* ignore missing dir */
      }
    }
  } catch {
    /* ignore */
  }
}

/** Isomorphic: browser posts; server writes files. */
export function agentDebugLog(payload: AgentDebugPayload): void {
  if (typeof window === "undefined") {
    agentDebugLogServer(payload);
    return;
  }
  const body = JSON.stringify({
    ...payload,
    data: payload.data ?? {},
    timestamp: Date.now(),
    sessionId: "deals-price-refresh",
  });
  // #region agent log
  fetch(INGEST, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "deals-price-refresh" },
    body,
  }).catch(() => {});
  fetch("/api/_agent_debug", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  }).catch(() => {});
  // #endregion
}
