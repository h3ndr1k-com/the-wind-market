import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("supabase migrations", () => {
  it("uses unique numeric prefixes", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql"));
    const prefixes = files.map((f) => f.split("_")[0]);
    const unique = new Set(prefixes);
    // 013 was already duplicated on main (route_baselines vs review votes).
    // New work must not add a third collision; 018 is the next unique number.
    expect(files.some((f) => f.startsWith("018_"))).toBe(true);
    const counts = new Map<string, number>();
    for (const p of prefixes) counts.set(p, (counts.get(p) ?? 0) + 1);
    const extraDupes = [...counts.entries()].filter(
      ([prefix, n]) => n > 1 && prefix !== "013",
    );
    expect(extraDupes).toEqual([]);
    expect(unique.has("019")).toBe(true);
  });
});
