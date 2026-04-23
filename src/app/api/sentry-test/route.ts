// Throwaway route that deliberately throws so we can confirm Sentry is
// wired end-to-end. Hit GET /api/_sentry-test once, then check the Sentry
// Issues tab. Safe to delete after verification.
import * as Sentry from "@sentry/nextjs";

export async function GET() {
  try {
    throw new Error(
      "Sentry smoke-test — " + new Date().toISOString() + " — wiring verified if you see this in Issues"
    );
  } catch (err) {
    Sentry.captureException(err);
    await Sentry.flush(2000); // serverless routes die fast; force-flush before response
    return Response.json(
      {
        ok: true,
        message: "Error sent to Sentry. Check https://corefix.sentry.io/issues/ in ~30s.",
      },
      { status: 200 }
    );
  }
}
