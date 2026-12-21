import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const forbiddenFareSourceStatus = [
  /Showing the fare from Find Deals/i,
  /fresher live quote/i,
  /checking for a fresher/i,
  /Checking latest fare/i,
  /This usually takes a few seconds/i,
  /we check for a fresher/i,
  /fare from deals/i,
];

function walkTsx(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsx(full, acc);
    else if (name.endsWith(".tsx") || name.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

describe("Check flight fare-source status copy", () => {
  const clientSrc = readFileSync(resolve(__dirname, "./FlightsClient.tsx"), "utf8");

  it("does not render transient fare-source or fresher-quote sentences", () => {
    for (const pattern of forbiddenFareSourceStatus) {
      expect(clientSrc).not.toMatch(pattern);
    }
    expect(clientSrc).not.toContain("aria-live=\"polite\"");
  });

  it("keeps a reserved quiet spinner slot on the price while the live quote loads", () => {
    expect(clientSrc).toContain("isFlightsPreviewAwaitingLiveUpgrade");
    expect(clientSrc).toContain("inline-flex h-5 w-5 shrink-0");
    expect(clientSrc).toContain("animate-spin");
    expect(clientSrc).toContain("tabular-nums");
    expect(clientSrc).toContain("aria-busy={awaitingLiveUpgrade}");
  });

  it("shows an explicit loading panel before the first fare lands", () => {
    expect(clientSrc).toContain("Searching flights...");
    expect(clientSrc).toContain('aria-label="Searching flights"');
    expect(clientSrc).toMatch(/loading && !price/);
  });

  it("does not keep the banner that used to sit above the fare card", () => {
    expect(clientSrc).not.toMatch(/liveDegraded \|\| awaitingLiveUpgrade/);
    expect(clientSrc).not.toContain("mb-4 rounded-xl border border-white/20");
  });
});

describe("no leftover Check-flight fare-source flash copy in src", () => {
  it("does not hardcode the deals-handoff fresher-quote sentences anywhere", () => {
    const files = walkTsx(resolve(__dirname, "../.."));
    const leftover: string[] = [];
    for (const file of files) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) continue;
      const src = readFileSync(file, "utf8");
      if (
        /Showing the fare from Find Deals/i.test(src) ||
        /fresher live quote/i.test(src) ||
        /checking for a fresher/i.test(src)
      ) {
        leftover.push(file);
      }
    }
    expect(leftover).toEqual([]);
  });
});
