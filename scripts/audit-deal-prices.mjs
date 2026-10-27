#!/usr/bin/env node
// Read-only audit: card price vs Check flight for every destination,
// origin YUL, currency CAD by default. No cache writes (GET only).
//
//   npx tsx scripts/audit-deal-prices.mjs
//   npx tsx scripts/audit-deal-prices.mjs --base http://127.0.0.1:3000 --limit 20
//   npx tsx scripts/audit-deal-prices.mjs --card-only
//
// Exit 0 always when the API is unreachable (prints how to run it).
// Exit 1 only when the API answered and mismatches exceeded the threshold.

import { pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchQuote(base, params) {
  const url = new URL("/api/flights/price", base);
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== "") url.searchParams.set(k, String(v));
  }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    const json = await res.json().catch(() => ({}));
    if (res.status === 429 && attempt < 6) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * attempt);
      continue;
    }
    const amountRaw = json.amount;
    const amount =
      amountRaw == null || amountRaw === ""
        ? null
        : Number.parseFloat(String(amountRaw));
    return {
      airport: params.destination,
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      currency: typeof json.currency === "string" ? json.currency : params.currency,
      reason:
        typeof json.reason === "string"
          ? json.reason
          : typeof json.error === "string"
            ? json.error
            : null,
      outboundStops: typeof json.outboundStops === "number" ? json.outboundStops : null,
      ok: res.ok,
      status: res.status,
    };
  }
}

async function probe(base) {
  try {
    const res = await fetch(new URL("/", base), { signal: AbortSignal.timeout(4000) });
    return res.ok || res.status === 307 || res.status === 308 || res.status === 404;
  } catch {
    return false;
  }
}

async function pool(items, concurrency, worker) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await worker(items[idx], idx);
      }
    }),
  );
  return out;
}

async function main() {
  const origin = (arg("origin", "YUL") ?? "YUL").toUpperCase();
  const currency = (arg("currency", "CAD") ?? "CAD").toUpperCase();
  const depart = arg("depart", "2026-10-30");
  const returnDate = arg("return", "2026-11-01");
  const base = (arg("base", process.env.AUDIT_BASE_URL || "http://127.0.0.1:3000") ?? "").replace(/\/$/, "");
  const threshold = Number(arg("threshold", "5")) || 5;
  const limit = arg("limit", "") ? Math.max(1, Number(arg("limit"))) : null;
  const concurrency = Math.max(1, Number(arg("concurrency", "2")) || 2);
  const cardOnly = hasFlag("card-only");
  const adults = 1;

  let buildDestinations;
  let representativeAirport;
  let destinationDisplayName;
  let pricingAirportsForDestination;
  let rowFromQuotes;
  let summarizeAudit;
  try {
    const dests = await import(pathToFileURL(path.join(root, "src/lib/destinations.ts")).href);
    const airports = await import(pathToFileURL(path.join(root, "src/lib/spot-airports.ts")).href);
    const audit = await import(pathToFileURL(path.join(root, "src/lib/deal-price-audit.ts")).href);
    buildDestinations = dests.buildDestinations;
    representativeAirport = dests.representativeAirport;
    destinationDisplayName = dests.destinationDisplayName;
    pricingAirportsForDestination = airports.pricingAirportsForDestination;
    rowFromQuotes = audit.rowFromQuotes;
    summarizeAudit = audit.summarizeAudit;
  } catch (err) {
    console.error("Could not load destination data. Run with: npx tsx scripts/audit-deal-prices.mjs");
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }

  const destinations = buildDestinations()
    .map((d) => ({
      destId: d.id,
      destName: destinationDisplayName(d),
      country: d.country,
      airports: pricingAirportsForDestination(representativeAirport(d), d.spots),
    }))
    .filter((d) => d.airports.length > 0);
  const selected = limit ? destinations.slice(0, limit) : destinations;

  const uniqueAirportCount = new Set(selected.flatMap((d) => d.airports)).size;
  console.log(
    `audit-deal-prices origin=${origin} currency=${currency} ${depart}..${returnDate} dests=${selected.length}/${destinations.length} airports=${uniqueAirportCount} base=${base} live=${cardOnly ? "off" : "on"}`,
  );

  const reachable = await probe(base);
  if (!reachable) {
    console.log(`API not reachable at ${base}. No live quotes were fetched.`);
    console.log("How to run this audit:");
    console.log("  1. Start the app: npm run dev");
    console.log("  2. npx tsx scripts/audit-deal-prices.mjs --origin YUL --currency CAD --depart 2026-10-30 --return 2026-11-01");
    console.log("  Optional: --base https://<preview-host> --card-only --limit 40 --threshold 5");
    console.log("  Do not point this at production unless you accept provider spend. The script only does GETs.");
    process.exit(0);
  }

  const uniqueAirports = [...new Set(selected.flatMap((d) => d.airports))];
  const quoteOne = async (airport, live) =>
    fetchQuote(base, {
      origin,
      destination: airport,
      depart,
      return: returnDate,
      adults,
      currency,
      ...(live ? { live: "1", fast: "1" } : { fast: "1" }),
    });

  const cardByAirport = new Map();
  await pool(uniqueAirports, concurrency, async (airport) => {
    cardByAirport.set(airport, await quoteOne(airport, false));
    process.stdout.write(".");
  });

  const checkByAirport = new Map();
  if (!cardOnly) {
    await pool(uniqueAirports, concurrency, async (airport) => {
      checkByAirport.set(airport, await quoteOne(airport, true));
      process.stdout.write("+");
    });
  }
  process.stdout.write("\n");

  const cardByDest = new Map(
    selected.map((d) => [d.destId, d.airports.map((a) => cardByAirport.get(a)).filter(Boolean)]),
  );
  const checkByDest = new Map(
    selected.map((d) => [
      d.destId,
      d.airports.map((a) => (cardOnly ? cardByAirport.get(a) : checkByAirport.get(a))).filter(Boolean),
    ]),
  );

  const rows = selected.map((d) =>
    rowFromQuotes({
      ...d,
      cardQuotes: cardByDest.get(d.destId) ?? [],
      checkQuotes: cardOnly
        ? (cardByDest.get(d.destId) ?? [])
        : (checkByDest.get(d.destId) ?? []),
    }),
  );
  const summary = summarizeAudit(rows, threshold);

  const quotes = [...cardByAirport.values(), ...checkByAirport.values()];
  const statusCounts = {};
  const reasonCounts = {};
  for (const q of quotes) {
    statusCounts[q.status] = (statusCounts[q.status] ?? 0) + 1;
    const reason = q.amount != null ? "priced" : (q.reason ?? `http_${q.status}`);
    reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
  }
  console.log(
    `summary dests=${summary.destinations} priced=${summary.priced} mismatches>${threshold}%=${summary.mismatches} noFlight=${summary.noFlight} statuses=${JSON.stringify(statusCounts)} reasons=${JSON.stringify(reasonCounts)}`,
  );
  if (summary.mismatchRows.length > 0) {
    console.log("mismatches:");
    for (const r of summary.mismatchRows) {
      console.log(
        `  ${r.destName} (${r.airports.join("/")}) card=${r.card?.amount ?? "-"} ${r.card?.currency ?? ""} check=${r.check?.amount ?? "-"} ${r.check?.currency ?? ""} gap=${r.mismatchPct?.toFixed(1)}%`,
      );
    }
  }
  if (summary.noFlightRows.length > 0) {
    console.log("no-flight:");
    for (const r of summary.noFlightRows) {
      console.log(`  ${r.destName} (${r.airports.join("/")}) ${r.country}`);
    }
  }

  const firstError = quotes.find((q) => q.status >= 500);
  if (firstError) {
    console.log(`warning: at least one ${firstError.status} from ${base} (reason=${firstError.reason})`);
  }

  process.exit(summary.mismatches > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
