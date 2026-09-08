import { NextResponse } from "next/server";
import { agentDebugLogServer } from "@/lib/agent-debug-log.server";

/** Temporary debug ingest for client-side NDJSON (deals pricing investigation). */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const json = (await request.json()) as {
      hypothesisId?: string;
      location?: string;
      message?: string;
      data?: Record<string, unknown>;
      runId?: string;
      timestamp?: number;
    };
    agentDebugLogServer({
      hypothesisId: json.hypothesisId ?? "?",
      location: json.location ?? "unknown",
      message: json.message ?? "",
      data: {
        ...(json.data ?? {}),
        ...(json.timestamp != null ? { clientTs: json.timestamp } : {}),
      },
      runId: json.runId,
    });
  } catch {
    /* swallow — never break the app for debug logging */
  }
  return NextResponse.json({ ok: true });
}
