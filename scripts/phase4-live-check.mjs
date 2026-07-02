// Phase 4 — ONE real capped call to each live API, logged raw to .tmp/.
// Mirrors the exact request shapes in lib/duffel.ts and lib/travelpayouts.ts so
// it validates the live contracts end-to-end. No looping. Skips an API whose
// token isn't configured (never fabricates a result).
//
// Run: node scripts/phase4-live-check.mjs
import { promises as fs } from "fs";
import path from "path";

// --- load .env.local without printing values ---
async function loadEnv() {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m) continue;
      const key = m[1];
      let val = m[2].trim().replace(/^["']|["']$/g, "");
      if (val && process.env[key] === undefined) process.env[key] = val;
    }
  } catch {}
}
await loadEnv();

const OUT = path.join(process.cwd(), ".tmp");
await fs.mkdir(OUT, { recursive: true });

const ORIGIN = "YUL";
const DEST = "CUN"; // Cancún — Yucatán kite region, reliable Duffel inventory
const DEPART = "2026-07-27";
const RETURN = "2026-08-03";
const MONTH = "2026-07";

const summary = { ranAt: new Date().toISOString(), route: `${ORIGIN}->${DEST}`, depart: DEPART, return: RETURN };

// ─── Duffel (lib/duffel.ts getLiveOffer) ──────────────────────────────────
async function duffel() {
  const token = process.env.DUFFEL_ACCESS_TOKEN;
  if (!token) { summary.duffel = { skipped: "no DUFFEL_ACCESS_TOKEN" }; return; }
  const version = process.env.DUFFEL_API_VERSION ?? "v2";
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    "Duffel-Version": version,
  };
  const slices = [
    { origin: ORIGIN, destination: DEST, departure_date: DEPART },
    { origin: DEST, destination: ORIGIN, departure_date: RETURN },
  ];
  const createRes = await fetch(
    "https://api.duffel.com/air/offer_requests?return_offers=false&supplier_timeout=8000",
    { method: "POST", headers, body: JSON.stringify({ data: { slices, passengers: [{ type: "adult" }], cabin_class: "economy", currency: "USD" } }) },
  );
  const createBody = await createRes.json();
  await fs.writeFile(path.join(OUT, "phase4-duffel-offer-request.json"), JSON.stringify(createBody, null, 2));
  const orId = createBody?.data?.id;
  if (!createRes.ok || !orId) { summary.duffel = { ok: false, status: createRes.status }; return; }

  const url = new URL("https://api.duffel.com/air/offers");
  url.searchParams.set("offer_request_id", orId);
  url.searchParams.set("sort", "total_amount");
  url.searchParams.set("max_connections", "1");
  url.searchParams.set("limit", "1");
  const offersRes = await fetch(url, { headers });
  const offersBody = await offersRes.json();
  await fs.writeFile(path.join(OUT, "phase4-duffel-offers.json"), JSON.stringify(offersBody, null, 2));
  const offer = offersBody?.data?.[0];
  summary.duffel = offer
    ? { ok: true, value: parseFloat(offer.total_amount), currency: offer.total_currency, offerId: offer.id, expiresAt: offer.expires_at ?? null }
    : { ok: true, value: null, note: "no <=1-connection offer returned" };
}

// ─── Travelpayouts (lib/travelpayouts.ts) ─────────────────────────────────
async function travelpayouts() {
  const token = process.env.TRAVELPAYOUTS_TOKEN;
  if (!token) { summary.travelpayouts = { skipped: "no TRAVELPAYOUTS_TOKEN" }; return; }
  const base = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
  const call = async (params, file) => {
    const url = new URL(base);
    url.searchParams.set("currency", "usd");
    url.searchParams.set("market", "us");
    url.searchParams.set("sorting", "price");
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: { "X-Access-Token": token, Accept: "application/json" } });
    const body = await res.json();
    await fs.writeFile(path.join(OUT, file), JSON.stringify(body, null, 2));
    return { status: res.status, rows: Array.isArray(body?.data) ? body.data.length : 0 };
  };
  const baseline = await call({ origin: ORIGIN, destination: DEST, departure_at: MONTH, one_way: "false", limit: "30" }, "phase4-tp-baseline.json");
  const current = await call({ origin: ORIGIN, destination: DEST, departure_at: DEPART, return_at: RETURN, one_way: "false", limit: "1" }, "phase4-tp-current.json");
  summary.travelpayouts = { baseline, current };
}

await duffel();
await travelpayouts();
await fs.writeFile(path.join(OUT, "phase4-summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
