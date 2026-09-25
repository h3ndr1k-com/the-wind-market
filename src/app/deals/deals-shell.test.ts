import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("deals first-paint shell", () => {
  const src = readFileSync(resolve(__dirname, "./page.tsx"), "utf8");

  it("reserves deal-card skeletons instead of a compact spinner well", () => {
    expect(src).toContain("DealCardSkeleton");
    expect(src).toContain("TopNav");
    expect(src).toContain("Footer");
    expect(src).not.toContain("min-h-[612px]");
    expect(src).not.toContain("min-h-[480px]");
  });
});
