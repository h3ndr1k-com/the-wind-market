import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatWindScoreDisplay } from "./format-wind-score";

describe("formatWindScoreDisplay", () => {
  it("rounds to one decimal", () => {
    expect(formatWindScoreDisplay(4.66)).toBe("4.7");
    expect(formatWindScoreDisplay(4.18)).toBe("4.2");
    expect(formatWindScoreDisplay(2.94)).toBe("2.9");
    expect(formatWindScoreDisplay(2.52)).toBe("2.5");
  });

  it("clamps out-of-range values", () => {
    expect(formatWindScoreDisplay(-1)).toBe("0.0");
    expect(formatWindScoreDisplay(6)).toBe("5.0");
  });

  it("handles non-finite input", () => {
    expect(formatWindScoreDisplay(Number.NaN)).toBe("0.0");
  });
});

const DISPLAY_SCAN_ROOTS = [
  join(process.cwd(), "src/components"),
  join(process.cwd(), "src/lib/copy.ts"),
  join(process.cwd(), "src/lib/email.ts"),
];

const DISPLAY_SCAN_SKIP = new Set([
  "spotlight-cursor.tsx",
  "spot-detail.tsx", // coordinate toFixed(2) for lat/lon, not wind scores
]);

function collectTsxTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      out.push(...collectTsxTsFiles(path));
    } else if (/\.(tsx|ts)$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

describe("wind score display grep guard", () => {
  it("display sites do not use toFixed(3)", () => {
    const files = DISPLAY_SCAN_ROOTS.flatMap((root) =>
      root.endsWith(".ts") ? [root] : collectTsxTsFiles(root),
    );
    const offenders = files.filter((file) => {
      const base = file.split("/").pop() ?? file;
      if (DISPLAY_SCAN_SKIP.has(base)) return false;
      return readFileSync(file, "utf8").includes(".toFixed(3)");
    });
    expect(offenders).toEqual([]);
  });

  it("star rating and wind value block use the shared formatter", () => {
    for (const rel of [
      "src/components/ui/star-rating.tsx",
      "src/components/ui/wind-value-block.tsx",
    ]) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      expect(src).toContain("formatWindScoreDisplay");
      expect(src).not.toMatch(/\.stars\.toFixed\(1\)/);
    }
    const starSrc = readFileSync(
      join(process.cwd(), "src/components/ui/star-rating.tsx"),
      "utf8",
    );
    expect(starSrc).not.toMatch(/clamped\.toFixed\(1\)/);
  });
});
